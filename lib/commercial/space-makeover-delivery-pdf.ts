import "server-only";

import { readFile } from "node:fs/promises";
import { join } from "node:path";

import fontkit from "@pdf-lib/fontkit";
import {
  PDFDocument,
  rgb,
  type PDFFont,
  type PDFPage,
} from "pdf-lib";
import sharp from "sharp";

import type { SpaceMakeoverDeliveryVersion } from "@/lib/commercial/space-makeover-delivery-versions";
import { readAuthorizedSpaceMakeoverImage } from "@/lib/commercial/space-makeover-delivery-access";

interface GeneratePdfInput {
  orderId: string;
  token: string;
  version: SpaceMakeoverDeliveryVersion;
}

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 48;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const BOTTOM_LIMIT = 58;
const MAX_IMAGES = 20;
const MAX_TOTAL_IMAGE_BYTES = 48 * 1024 * 1024;

const COLORS = {
  text: rgb(0.12, 0.16, 0.22),
  muted: rgb(0.38, 0.43, 0.50),
  accent: rgb(0.16, 0.34, 0.48),
  line: rgb(0.87, 0.89, 0.92),
};

function safeText(value: unknown, fallback = "未填写"): string {
  if (typeof value !== "string") return fallback;

  const normalized = value
    .replace(/\u0000/g, "")
    .replace(/\r\n/g, "\n")
    .trim();

  return normalized || fallback;
}

function money(value: number): string {
  if (!Number.isSafeInteger(value) || value < 0) {
    return "待确认";
  }

  return `¥${(value / 100).toFixed(2)}`;
}

function formatDate(value: number): string {
  const date = new Date(value);

  if (!Number.isFinite(date.getTime())) {
    return "未记录";
  }

  return date.toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
  });
}

function wrapText(
  value: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number,
): string[] {
  const result: string[] = [];
  const paragraphs = value.split("\n");

  for (const paragraph of paragraphs) {
    if (!paragraph) {
      result.push("");
      continue;
    }

    let current = "";

    for (const character of Array.from(paragraph)) {
      const candidate = current + character;

      if (
        current &&
        font.widthOfTextAtSize(candidate, fontSize) > maxWidth
      ) {
        result.push(current);
        current = character;
      } else {
        current = candidate;
      }
    }

    if (current) result.push(current);
  }

  return result.length > 0 ? result : [""];
}

class PdfLayout {
  private page: PDFPage;
  private y: number;

  constructor(
    private readonly pdf: PDFDocument,
    private readonly font: PDFFont,
  ) {
    this.page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    this.y = PAGE_HEIGHT - MARGIN;
  }

  private newPage(): void {
    this.page = this.pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    this.y = PAGE_HEIGHT - MARGIN;
  }

  private ensureSpace(height: number): void {
    if (this.y - height < BOTTOM_LIMIT) {
      this.newPage();
    }
  }

  drawTitle(value: string): void {
    this.ensureSpace(54);

    this.page.drawText(value, {
      x: MARGIN,
      y: this.y - 25,
      size: 19,
      font: this.font,
      color: COLORS.accent,
    });

    this.y -= 42;

    this.page.drawLine({
      start: { x: MARGIN, y: this.y },
      end: { x: PAGE_WIDTH - MARGIN, y: this.y },
      thickness: 1,
      color: COLORS.line,
    });

    this.y -= 24;
  }

  drawHeading(value: string): void {
    this.ensureSpace(34);

    this.page.drawText(value, {
      x: MARGIN,
      y: this.y - 16,
      size: 12,
      font: this.font,
      color: COLORS.accent,
    });

    this.y -= 27;
  }

  drawParagraph(
    value: string,
    options?: {
      size?: number;
      color?: ReturnType<typeof rgb>;
      lineHeight?: number;
    },
  ): void {
    const size = options?.size ?? 9.5;
    const lineHeight = options?.lineHeight ?? 16;
    const color = options?.color ?? COLORS.text;

    const lines = wrapText(
      safeText(value),
      this.font,
      size,
      CONTENT_WIDTH,
    );

    for (const line of lines) {
      this.ensureSpace(lineHeight);

      if (line) {
        this.page.drawText(line, {
          x: MARGIN,
          y: this.y - size,
          size,
          font: this.font,
          color,
        });
      }

      this.y -= lineHeight;
    }

    this.y -= 5;
  }

  drawField(label: string, value: string): void {
    this.drawParagraph(`${label}：${value}`, {
      size: 9.5,
      lineHeight: 16,
    });
  }

  async drawImage(
    imageBytes: Uint8Array,
    index: number,
  ): Promise<void> {
    const image = await this.pdf.embedPng(imageBytes);

    const maxWidth = CONTENT_WIDTH;
    const maxHeight = 570;

    const scale = Math.min(
      maxWidth / image.width,
      maxHeight / image.height,
      1,
    );

    const width = image.width * scale;
    const height = image.height * scale;

    this.ensureSpace(Math.min(height + 48, PAGE_HEIGHT - 120));

    if (this.y - height < BOTTOM_LIMIT) {
      this.newPage();
    }

    this.drawParagraph(`效果图 ${index + 1}`, {
      size: 10,
      color: COLORS.accent,
    });

    this.ensureSpace(height + 10);

    this.page.drawImage(image, {
      x: MARGIN + (CONTENT_WIDTH - width) / 2,
      y: this.y - height,
      width,
      height,
    });

    this.y -= height + 24;
  }

  finish(): void {
    const pages = this.pdf.getPages();

    pages.forEach((page, index) => {
      page.drawLine({
        start: { x: MARGIN, y: 38 },
        end: { x: PAGE_WIDTH - MARGIN, y: 38 },
        thickness: 0.5,
        color: COLORS.line,
      });

      page.drawText(
        `AIOS SPACE MAKEOVER  |  ${index + 1} / ${pages.length}`,
        {
          x: MARGIN,
          y: 24,
          size: 7.5,
          font: this.font,
          color: COLORS.muted,
        },
      );
    });
  }
}

export async function generateSpaceMakeoverDeliveryPdf(
  input: GeneratePdfInput,
): Promise<Uint8Array> {
  const { orderId, token, version } = input;

  if (
    !orderId ||
    !token ||
    version.orderId !== orderId ||
    !version.id
  ) {
    throw new Error("SPACE_MAKEOVER_PDF_INVALID_INPUT");
  }

  if (version.images.length > MAX_IMAGES) {
    throw new Error("SPACE_MAKEOVER_PDF_IMAGE_LIMIT");
  }

  const pdf = await PDFDocument.create();

  pdf.registerFontkit(fontkit);

  const fontBytes = await readFile(
    join(
      process.cwd(),
      "public",
      "fonts",
      "NotoSansSC-VF.ttf",
    ),
  );

  const font = await pdf.embedFont(fontBytes, {
    subset: true,
  });

  pdf.setTitle(
    `空间改造正式交付报告 V${version.versionNumber}`,
  );
  pdf.setAuthor("AIOS Space Makeover");
  pdf.setSubject("空间优化与改造方案正式交付");
  pdf.setCreator("AIOS Alpha");

  const layout = new PdfLayout(pdf, font);

  layout.drawTitle("空间改造正式交付报告");

  layout.drawParagraph(
    `正式版本：V${version.versionNumber}`,
  );
  layout.drawParagraph(
    `归档时间：${formatDate(version.createdAt)}`,
  );

  layout.drawHeading("订单信息");

  layout.drawField(
    "客户",
    safeText(version.order.customerName),
  );
  layout.drawField(
    "城市",
    safeText(version.order.city),
  );
  layout.drawField(
    "改造空间",
    safeText(version.order.spaceType),
  );
  layout.drawField(
    "空间尺寸",
    safeText(version.order.dimensions),
  );
  layout.drawField(
    "客户预算",
    safeText(version.order.budget),
  );
  layout.drawField(
    "服务报价",
    money(version.order.quotedAmountFen),
  );

  layout.drawHeading("一、空间问题诊断");
  layout.drawParagraph(version.document.problemSummary);

  layout.drawHeading("二、空间布局方案");
  layout.drawParagraph(version.document.layoutPlan);

  layout.drawHeading("三、设计说明");
  layout.drawParagraph(version.document.designNotes);

  layout.drawHeading("四、正式效果图");

  let totalImageBytes = 0;

  for (let index = 0; index < version.images.length; index += 1) {
    const archivedImage = version.images[index];

    const image = await readAuthorizedSpaceMakeoverImage(
      orderId,
      token,
      version.id,
      archivedImage.id,
    );

    totalImageBytes += image.sizeBytes;

    if (totalImageBytes > MAX_TOTAL_IMAGE_BYTES) {
      throw new Error("SPACE_MAKEOVER_PDF_IMAGE_SIZE_LIMIT");
    }

    const source = Buffer.from(image.body);

    // Decode JPEG, PNG and WebP into a consistent PNG format.
    const png = await sharp(source, {
      failOn: "error",
      limitInputPixels: 40_000_000,
    })
      .rotate()
      .png()
      .toBuffer();

    await layout.drawImage(
      new Uint8Array(png),
      index,
    );
  }

  if (version.images.length === 0) {
    layout.drawParagraph("本正式版本未包含图片资产。");
  }

  layout.drawHeading("五、家具采购清单");

  if (version.document.shoppingItems.length === 0) {
    layout.drawParagraph("本版本没有采购清单项目。");
  } else {
    for (const item of version.document.shoppingItems) {
      layout.drawParagraph(
        [
          `项目：${safeText(item.name)}`,
          `规格：${safeText(item.specification)}`,
          `数量：${item.quantity} ${safeText(item.unit, "")}`,
          `单价：${money(item.unitPriceFen)}`,
          `备注：${safeText(item.note, "")}`,
        ].join(" | "),
        {
          size: 9,
          lineHeight: 15,
        },
      );
    }
  }

  layout.drawHeading("六、预算说明");
  layout.drawParagraph(version.document.budgetNotes);

  layout.drawHeading("七、客户交付说明");
  layout.drawParagraph(version.document.customerHandover);

  layout.drawHeading("安全与服务边界");

  layout.drawParagraph(
    "本报告为非施工图性质的空间优化建议，不构成建筑结构安全鉴定或专业施工设计。涉及承重结构、燃气、电气、防水等事项，须由具备相应资质的专业人员现场核查。",
    {
      size: 9,
      lineHeight: 15,
    },
  );

  layout.finish();

  return pdf.save({
    useObjectStreams: false,
  });
}
