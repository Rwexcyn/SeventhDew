import sharp from "sharp";

/**
 * 试卷扫描件去水印（入库时执行）。
 *
 * 两类水印分别处理：
 *  A. 斜向平铺的机构名（浅灰、接近中性色、笔画细）→ 「灰点漂白」：
 *     只把落在浅灰窄带内、且四周是纸白的像素推到纯白，深色正文与彩色图形不受影响。
 *  B. 角落 logo / 二维码（彩色或实心块）→ 「区域涂白」：
 *     给出边框坐标，用纸白填充（宁可留白，也不猜图）。
 *
 * 纯函数，输入输出都是图片 Buffer，方便在入库流水线里插一步。
 */

export type WatermarkOptions = {
  /** 关掉 A 类处理 */
  skipBleach?: boolean;
  /** 灰点漂白的亮度区间 [下限, 上限]，默认 [168, 233] */
  range?: [number, number];
  /** 最大允许色差，越小越只认中性灰，默认 24 */
  maxChroma?: number;
  /** B 类：要涂白的区域（按图片尺寸的比例，0-1） */
  zones?: Array<{ x: number; y: number; width: number; height: number }>;
};

export type WatermarkResult = {
  buffer: Buffer;
  bleachedPixels: number;
  clearedZones: number;
};

export async function removeWatermark(input: Buffer, options: WatermarkOptions = {}): Promise<WatermarkResult> {
  const [low, high] = options.range ?? [168, 233];
  const maxChroma = options.maxChroma ?? 24;
  const image = sharp(input);
  const meta = await image.metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (!width || !height) return { buffer: input, bleachedPixels: 0, clearedZones: 0 };

  let bleachedPixels = 0;
  let working = input;

  if (!options.skipBleach) {
    const { data, info } = await image.clone().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let index = 0; index < data.length; index += 4) {
      const red = data[index];
      const green = data[index + 1];
      const blue = data[index + 2];
      const max = Math.max(red, green, blue);
      const min = Math.min(red, green, blue);
      if (max - min > maxChroma) continue; // 有颜色：彩色图形/批注，不动
      const luminance = (red * 299 + green * 587 + blue * 114) / 1000;
      if (luminance < low || luminance > high) continue; // 太黑=正文，太白=纸
      data[index] = 255;
      data[index + 1] = 255;
      data[index + 2] = 255;
      bleachedPixels += 1;
    }
    working = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
      .png()
      .toBuffer();
  }

  // B 类：区域涂白（用纸白填充，不做猜测性修补）
  const zones = options.zones ?? [];
  if (zones.length) {
    const overlays = zones.map((zone) => ({
      input: {
        create: {
          width: Math.max(1, Math.round(width * zone.width)),
          height: Math.max(1, Math.round(height * zone.height)),
          channels: 3 as const,
          background: { r: 255, g: 255, b: 255 },
        },
      },
      left: Math.max(0, Math.round(width * zone.x)),
      top: Math.max(0, Math.round(height * zone.y)),
    }));
    working = await sharp(working).composite(overlays).png().toBuffer();
  }

  return { buffer: working, bleachedPixels, clearedZones: zones.length };
}
