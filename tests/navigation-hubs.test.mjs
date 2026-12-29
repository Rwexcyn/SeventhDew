import assert from "node:assert/strict";
import test from "node:test";
import {
  HUB_DEFINITIONS,
  SETTINGS_TABS,
  getVisibleSectionTabs,
  isReviewWorkspacePath,
  isSectionTabActive,
  resolveActiveSectionId,
} from "../lib/navigation-hubs.ts";

test("5 consolidated hubs cover every workspace route without exposing settings in main nav", () => {
  assert.deepEqual(
    HUB_DEFINITIONS.map((hub) => hub.id),
    ["workbench", "bank", "lessons", "studio", "papers"],
  );
  assert.deepEqual(
    HUB_DEFINITIONS.map((hub) => hub.label),
    ["工作台", "题库中心", "新课与画板", "AI 教研工坊", "组卷与批改"],
  );
  assert.equal(SETTINGS_TABS.length, 5);
});

test("resolveActiveSectionId maps all top-level and nested routes to the right consolidated hub", () => {
  assert.equal(resolveActiveSectionId("/"), "workbench");
  assert.equal(resolveActiveSectionId("/review/doc-123"), "workbench");
  assert.equal(resolveActiveSectionId("/review/doc-123/logs"), "workbench");

  assert.equal(resolveActiveSectionId("/bank"), "bank");
  assert.equal(resolveActiveSectionId("/wrong-book"), "bank");
  assert.equal(resolveActiveSectionId("/duplicates"), "bank");

  assert.equal(resolveActiveSectionId("/knowledge-map"), "lessons");
  assert.equal(resolveActiveSectionId("/math-lab"), "lessons");

  assert.equal(resolveActiveSectionId("/question-studio"), "studio");
  assert.equal(resolveActiveSectionId("/topic-factory"), "studio");

  assert.equal(resolveActiveSectionId("/papers/new"), "papers");
  assert.equal(resolveActiveSectionId("/papers"), "papers");
  assert.equal(resolveActiveSectionId("/papers/paper-42"), "papers");
  assert.equal(resolveActiveSectionId("/papers/paper-42/preview"), "papers");
  assert.equal(resolveActiveSectionId("/papers/uploaded/doc-9"), "papers");
  assert.equal(resolveActiveSectionId("/handwriting-grade"), "papers");
  assert.equal(resolveActiveSectionId("/classes"), "papers");
  assert.equal(resolveActiveSectionId("/assignments"), "papers");
  assert.equal(resolveActiveSectionId("/assignments/asg-1"), "papers");

  assert.equal(resolveActiveSectionId("/settings/models"), "settings");
  assert.equal(resolveActiveSectionId("/settings/skills"), "settings");
  assert.equal(resolveActiveSectionId("/settings/usage"), "settings");
  assert.equal(resolveActiveSectionId("/settings/backups"), "settings");
  assert.equal(resolveActiveSectionId("/settings/branding"), "settings");
});

test("getVisibleSectionTabs filters school-only tabs in personal mode and includes them in school mode", () => {
  assert.deepEqual(
    getVisibleSectionTabs("papers", "personal").map((t) => t.label),
    ["智能组卷", "试卷库", "AI 手写批改"],
  );
  assert.deepEqual(
    getVisibleSectionTabs("papers", "school").map((t) => t.label),
    ["智能组卷", "试卷库", "AI 手写批改", "班级学生", "作业批改"],
  );
  assert.deepEqual(
    getVisibleSectionTabs("bank", "personal").map((t) => t.label),
    ["我的题库", "错题本", "题库查重"],
  );
  assert.deepEqual(
    getVisibleSectionTabs("lessons", "personal").map((t) => t.label),
    ["新课讲义", "知识星图", "动态画板 2.0"],
  );
  assert.deepEqual(
    getVisibleSectionTabs("studio", "personal").map((t) => t.label),
    ["原创命题工坊", "微专题讲义工厂"],
  );
});

test("isSectionTabActive disambiguates query-string views and paper builder vs paper library routes", () => {
  // Lessons hub: /knowledge-map?view=mindmap vs /knowledge-map vs /math-lab
  assert.equal(isSectionTabActive("lessons-outline", "/knowledge-map", "?view=mindmap"), true);
  assert.equal(isSectionTabActive("lessons-starmap", "/knowledge-map", "?view=mindmap"), false);
  assert.equal(isSectionTabActive("lessons-outline", "/knowledge-map", "?lesson=hs-fn-1"), true);
  assert.equal(isSectionTabActive("lessons-starmap", "/knowledge-map", ""), true);
  assert.equal(isSectionTabActive("lessons-outline", "/knowledge-map", ""), false);
  assert.equal(isSectionTabActive("lessons-mathlab", "/math-lab", ""), true);

  // Papers hub: builder (/papers/new, /papers/[paperId]) vs library (/papers, /papers/[id]/preview, /papers/uploaded/[id])
  assert.equal(isSectionTabActive("papers-builder", "/papers/new", ""), true);
  assert.equal(isSectionTabActive("papers-library", "/papers/new", ""), false);
  assert.equal(isSectionTabActive("papers-builder", "/papers/abc-123", ""), true);
  assert.equal(isSectionTabActive("papers-library", "/papers/abc-123", ""), false);
  assert.equal(isSectionTabActive("papers-library", "/papers", ""), true);
  assert.equal(isSectionTabActive("papers-library", "/papers/abc-123/preview", ""), true);
  assert.equal(isSectionTabActive("papers-library", "/papers/uploaded/doc-7", ""), true);
  assert.equal(isSectionTabActive("papers-builder", "/papers/abc-123/preview", ""), false);
});

test("isReviewWorkspacePath matches only exact 100dvh review workspace and not logs subpage", () => {
  assert.equal(isReviewWorkspacePath("/review/doc-123"), true);
  assert.equal(isReviewWorkspacePath("/review/doc-123/logs"), false);
  assert.equal(isReviewWorkspacePath("/"), false);
});
