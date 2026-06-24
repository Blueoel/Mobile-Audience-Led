import type { SeatLayout } from "@mobile-led/shared-types";

const BLACK = "#000000";

function componentToHex(value: number) {
  return Math.round(value).toString(16).padStart(2, "0").toUpperCase();
}

function rgbToHex(red: number, green: number, blue: number) {
  return `#${componentToHex(red)}${componentToHex(green)}${componentToHex(blue)}`;
}

function createCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export function canvasToSeatColors(
  source: HTMLCanvasElement,
  layout: SeatLayout
) {
  const sample = createCanvas(layout.columns, layout.rows);
  const context = sample.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Canvas를 사용할 수 없습니다.");

  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.fillStyle = BLACK;
  context.fillRect(0, 0, sample.width, sample.height);
  context.drawImage(source, 0, 0, sample.width, sample.height);

  const pixels = context.getImageData(0, 0, sample.width, sample.height).data;
  return Object.fromEntries(
    layout.seats.map((seat) => {
      const index = (seat.row * layout.columns + seat.column) * 4;
      const alpha = pixels[index + 3] ?? 0;
      if (alpha < 32) return [seat.code, BLACK];
      return [
        seat.code,
        rgbToHex(
          pixels[index] ?? 0,
          pixels[index + 1] ?? 0,
          pixels[index + 2] ?? 0
        ),
      ];
    })
  );
}

export async function renderPngFrame(file: File, layout: SeatLayout) {
  if (file.type !== "image/png") {
    throw new Error("PNG 파일만 업로드할 수 있습니다.");
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error("PNG 파일은 5MB 이하여야 합니다.");
  }

  const bitmap = await createImageBitmap(file);
  const canvas = createCanvas(800, 600);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas를 사용할 수 없습니다.");

  context.fillStyle = BLACK;
  context.fillRect(0, 0, canvas.width, canvas.height);
  const scale = Math.min(
    canvas.width / bitmap.width,
    canvas.height / bitmap.height
  );
  const width = bitmap.width * scale;
  const height = bitmap.height * scale;
  context.drawImage(
    bitmap,
    (canvas.width - width) / 2,
    (canvas.height - height) / 2,
    width,
    height
  );
  bitmap.close();
  return canvasToSeatColors(canvas, layout);
}

export function monochromeFrame(
  colors: Record<string, string>,
  foreground: string,
  threshold = 96
) {
  return Object.fromEntries(
    Object.entries(colors).map(([seatCode, color]) => {
      const red = Number.parseInt(color.slice(1, 3), 16);
      const green = Number.parseInt(color.slice(3, 5), 16);
      const blue = Number.parseInt(color.slice(5, 7), 16);
      const luminance = red * 0.2126 + green * 0.7152 + blue * 0.0722;
      return [seatCode, luminance >= threshold ? foreground : BLACK];
    })
  );
}

export function renderTextFrame(
  text: string,
  layout: SeatLayout,
  foreground: string
) {
  const value = text.trim();
  if (!value) throw new Error("표시할 문구를 입력해 주세요.");
  if (value.length > 20) throw new Error("문구는 20자 이하로 입력해 주세요.");

  const canvas = createCanvas(800, 600);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas를 사용할 수 없습니다.");
  context.fillStyle = BLACK;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = foreground;
  context.textAlign = "center";
  context.textBaseline = "middle";

  let fontSize = 260;
  do {
    context.font = `900 ${fontSize}px "Arial", "Noto Sans KR", sans-serif`;
    if (context.measureText(value).width <= canvas.width * 0.9) break;
    fontSize -= 10;
  } while (fontSize > 60);

  context.fillText(value, canvas.width / 2, canvas.height / 2);
  return canvasToSeatColors(canvas, layout);
}
