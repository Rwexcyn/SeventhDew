import "server-only";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { validatePythonVerifyCode, type PythonVerifyResult } from "./question-studio";

const ALLOWED_MODULES = ["math", "fractions", "decimal", "statistics", "itertools", "cmath"];

const SANDBOX_RUNNER = `
import ast, sys, math, fractions, decimal, statistics, itertools, cmath

ALLOWED_MODULES = ${JSON.stringify(ALLOWED_MODULES)}
FORBIDDEN_NAMES = {
    "open", "exec", "eval", "compile", "__import__", "getattr", "setattr",
    "delattr", "globals", "locals", "vars", "dir", "breakpoint", "input",
    "type", "object", "memoryview", "help", "exit", "quit"
}

code = sys.stdin.read()
if not code.strip():
    print("EMPTY")
    sys.exit(2)

try:
    tree = ast.parse(code, mode="exec")
except SyntaxError as exc:
    print(f"SYNTAX: {exc.msg}", file=sys.stderr)
    sys.exit(3)

for node in ast.walk(tree):
    if isinstance(node, ast.Import):
        for alias in node.names:
            root = alias.name.split(".")[0]
            if root not in ALLOWED_MODULES:
                print(f"BLOCKED_IMPORT: {alias.name}", file=sys.stderr)
                sys.exit(4)
    elif isinstance(node, ast.ImportFrom):
        root = (node.module or "").split(".")[0]
        if root not in ALLOWED_MODULES:
            print(f"BLOCKED_IMPORT: {node.module}", file=sys.stderr)
            sys.exit(4)
    elif isinstance(node, ast.Attribute):
        if node.attr.startswith("_"):
            print(f"BLOCKED_ATTR: {node.attr}", file=sys.stderr)
            sys.exit(4)
    elif isinstance(node, ast.Name):
        if node.id.startswith("_") or node.id in FORBIDDEN_NAMES:
            print(f"BLOCKED_NAME: {node.id}", file=sys.stderr)
            sys.exit(4)

def safe_import(name, globals=None, locals=None, fromlist=(), level=0):
    root = name.split(".")[0]
    if root not in ALLOWED_MODULES:
        raise ImportError(f"Module not allowed: {name}")
    return __import__(name, globals, locals, fromlist, level)

safe_builtins = {
    "__import__": safe_import,
    "abs": abs, "all": all, "any": any, "bool": bool, "complex": complex,
    "dict": dict, "divmod": divmod, "enumerate": enumerate, "float": float,
    "int": int, "len": len, "list": list, "map": map, "max": max, "min": min,
    "pow": pow, "print": print, "range": range, "reversed": reversed,
    "round": round, "set": set, "sorted": sorted, "str": str, "sum": sum,
    "tuple": tuple, "zip": zip, "AssertionError": AssertionError,
    "ValueError": ValueError, "ZeroDivisionError": ZeroDivisionError,
}

env = {
    "__builtins__": safe_builtins,
    "math": math,
    "Fraction": fractions.Fraction,
    "Decimal": decimal.Decimal,
    "statistics": statistics,
    "itertools": itertools,
    "cmath": cmath,
}

try:
    exec(compile(tree, "<verify>", "exec"), env, env)
except AssertionError as exc:
    msg = str(exc).strip() or "断言未通过，计算结果与参考答案不一致"
    print(f"MISMATCH: {msg}", file=sys.stderr)
    sys.exit(10)
except Exception as exc:
    print(f"RUNTIME: {type(exc).__name__}: {exc}", file=sys.stderr)
    sys.exit(11)
`;

function resolvePythonBin(): string | null {
  const candidates = [
    path.join(process.cwd(), ".runtime", "python", "bin", "python"),
    path.join(process.cwd(), ".runtime", "python", "bin", "python3"),
    "/usr/bin/python3",
    "/opt/homebrew/bin/python3",
  ];
  for (const bin of candidates) {
    if (existsSync(bin)) return bin;
  }
  return null;
}

export async function runSandboxedPythonVerify(code: string | null | undefined): Promise<PythonVerifyResult> {
  const precheck = validatePythonVerifyCode(code);
  if (!precheck.ok) {
    return {
      status: "skipped",
      summary: precheck.reason ?? "未提供有效验算代码",
      code: undefined,
    };
  }
  const pythonBin = resolvePythonBin();
  if (!pythonBin) {
    return {
      status: "skipped",
      summary: "未检测到本地 Python 运行环境，已跳过数值验算",
      code: precheck.code,
    };
  }

  return new Promise<PythonVerifyResult>((resolve) => {
    const child = execFile(
      pythonBin,
      ["-I", "-c", SANDBOX_RUNNER],
      {
        timeout: 2500,
        maxBuffer: 64 * 1024,
        env: { PATH: "/usr/bin:/bin", PYTHONNOUSERSITE: "1", NODE_ENV: process.env.NODE_ENV },
      },
      (error, stdout, stderr) => {
        const outText = String(stdout ?? "").trim();
        const errText = String(stderr ?? "").trim();
        if (!error) {
          resolve({
            status: "passed",
            summary: outText ? outText.slice(0, 220) : "程序验算断言全部通过",
            code: precheck.code,
          });
          return;
        }
        const exitCode = (error as { code?: number | string }).code;
        if (error.killed || exitCode === "ETIMEDOUT") {
          resolve({
            status: "error",
            summary: "验算超时（超过 2.5 秒）",
            code: precheck.code,
          });
          return;
        }
        if (exitCode === 10 || errText.startsWith("MISMATCH:")) {
          resolve({
            status: "mismatch",
            summary: errText.replace(/^MISMATCH:\s*/, "").slice(0, 220) || "程序验算发现结果不一致",
            code: precheck.code,
          });
          return;
        }
        if (exitCode === 4 || errText.startsWith("BLOCKED_")) {
          resolve({
            status: "skipped",
            summary: `安全沙盒已拦截：${errText.slice(0, 140)}`,
            code: undefined,
          });
          return;
        }
        resolve({
          status: "error",
          summary: (errText || "验算脚本运行出错").replace(/^(SYNTAX|RUNTIME):\s*/, "").slice(0, 220),
          code: precheck.code,
        });
      },
    );
    if (child.stdin) {
      child.stdin.write(precheck.code, "utf8");
      child.stdin.end();
    }
  });
}
