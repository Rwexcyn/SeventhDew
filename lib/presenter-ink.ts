/**
 * Normalized pressure-sensitive ink rendering for ClassroomPresenter.
 * Coordinates are normalized to [0, 1] so strokes stay aligned across window resizes.
 */

export type InkPoint = {
  x: number;
  y: number;
  /** Optional Apple Pencil / stylus pressure in [0, 1]. Defaults to 0.5 for mouse/touch. */
  p?: number;
};

export type InkStroke = {
  id: string;
  color: string;
  width: number;
  points: InkPoint[];
};

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function pressureWidth(baseWidth: number, pressure: number | undefined) {
  const p = pressure === undefined || !Number.isFinite(pressure) ? 0.5 : clamp(pressure, 0.08, 1);
  return baseWidth * (0.58 + p * 0.88);
}

export function shouldKeepPoint(prev: InkPoint | undefined, next: InkPoint, minDist = 0.0022): boolean {
  if (!prev) return true;
  return Math.hypot(next.x - prev.x, next.y - prev.y) >= minDist;
}

/**
 * Draw one normalized stroke with quadratic Bézier midpoint smoothing and pressure modulation.
 */
export function drawSmoothStroke(
  ctx: CanvasRenderingContext2D,
  stroke: InkStroke,
  widthPx: number,
  heightPx: number,
) {
  const pts = stroke.points;
  if (!pts.length || widthPx <= 0 || heightPx <= 0) return;

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = stroke.color;
  ctx.fillStyle = stroke.color;

  if (pts.length === 1) {
    const p = pts[0];
    const r = pressureWidth(stroke.width, p.p) / 2;
    ctx.beginPath();
    ctx.arc(p.x * widthPx, p.y * heightPx, Math.max(1, r), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (pts.length === 2) {
    const a = pts[0];
    const b = pts[1];
    ctx.lineWidth = pressureWidth(stroke.width, b.p);
    ctx.beginPath();
    ctx.moveTo(a.x * widthPx, a.y * heightPx);
    ctx.lineTo(b.x * widthPx, b.y * heightPx);
    ctx.stroke();
    ctx.restore();
    return;
  }

  let prevMidX = ((pts[0].x + pts[1].x) / 2) * widthPx;
  let prevMidY = ((pts[0].y + pts[1].y) / 2) * heightPx;

  ctx.lineWidth = pressureWidth(stroke.width, pts[0].p);
  ctx.beginPath();
  ctx.moveTo(pts[0].x * widthPx, pts[0].y * heightPx);
  ctx.lineTo(prevMidX, prevMidY);
  ctx.stroke();

  for (let i = 1; i < pts.length - 1; i += 1) {
    const curr = pts[i];
    const next = pts[i + 1];
    const midX = ((curr.x + next.x) / 2) * widthPx;
    const midY = ((curr.y + next.y) / 2) * heightPx;
    ctx.lineWidth = pressureWidth(stroke.width, curr.p);
    ctx.beginPath();
    ctx.moveTo(prevMidX, prevMidY);
    ctx.quadraticCurveTo(curr.x * widthPx, curr.y * heightPx, midX, midY);
    ctx.stroke();
    prevMidX = midX;
    prevMidY = midY;
  }

  const last = pts[pts.length - 1];
  ctx.lineWidth = pressureWidth(stroke.width, last.p);
  ctx.beginPath();
  ctx.moveTo(prevMidX, prevMidY);
  ctx.lineTo(last.x * widthPx, last.y * heightPx);
  ctx.stroke();

  ctx.restore();
}

/**
 * Draw ONLY newly appended points for a stroke in O(new points) time without clearing the canvas.
 */
export function drawStrokeIncrement(
  ctx: CanvasRenderingContext2D,
  stroke: InkStroke,
  prevCount: number,
  widthPx: number,
  heightPx: number,
) {
  const pts = stroke.points;
  const len = pts.length;
  if (len === 0 || len <= prevCount || widthPx <= 0 || heightPx <= 0) return;

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = stroke.color;
  ctx.fillStyle = stroke.color;

  if (len === 1) {
    const p = pts[0];
    const r = pressureWidth(stroke.width, p.p) / 2;
    ctx.beginPath();
    ctx.arc(p.x * widthPx, p.y * heightPx, Math.max(1, r), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (len === 2) {
    const a = pts[0];
    const b = pts[1];
    ctx.lineWidth = pressureWidth(stroke.width, b.p);
    ctx.beginPath();
    ctx.moveTo(a.x * widthPx, a.y * heightPx);
    ctx.lineTo(b.x * widthPx, b.y * heightPx);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (prevCount < 3) {
    ctx.lineWidth = pressureWidth(stroke.width, pts[0].p);
    ctx.beginPath();
    ctx.moveTo(pts[0].x * widthPx, pts[0].y * heightPx);
    ctx.lineTo(((pts[0].x + pts[1].x) / 2) * widthPx, ((pts[0].y + pts[1].y) / 2) * heightPx);
    ctx.stroke();
  }

  const startI = Math.max(1, prevCount - 1);
  for (let i = startI; i < len - 1; i += 1) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const next = pts[i + 1];
    const startMidX = ((prev.x + curr.x) / 2) * widthPx;
    const startMidY = ((prev.y + curr.y) / 2) * heightPx;
    const endMidX = ((curr.x + next.x) / 2) * widthPx;
    const endMidY = ((curr.y + next.y) / 2) * heightPx;
    ctx.lineWidth = pressureWidth(stroke.width, curr.p);
    ctx.beginPath();
    ctx.moveTo(startMidX, startMidY);
    ctx.quadraticCurveTo(curr.x * widthPx, curr.y * heightPx, endMidX, endMidY);
    ctx.stroke();
  }

  ctx.restore();
}

export function drawAllStrokes(
  ctx: CanvasRenderingContext2D,
  strokes: InkStroke[],
  widthPx: number,
  heightPx: number,
) {
  ctx.clearRect(0, 0, widthPx, heightPx);
  for (const stroke of strokes) {
    drawSmoothStroke(ctx, stroke, widthPx, heightPx);
  }
}

export function createStrokeId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID().slice(0, 12);
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}
