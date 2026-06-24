import { createHmac, timingSafeEqual } from "node:crypto";
import type {
  ControlTarget,
  SeatDefinition,
  SeatLayout,
} from "@mobile-led/shared-types";

function normalizeSeatCode(value: string) {
  const match = /^([A-Z]+)0*(\d+)$/.exec(value.trim().toUpperCase());
  return match
    ? `${match[1]}${String(Number(match[2])).padStart(2, "0")}`
    : value.trim().toUpperCase();
}

export class SeatMap {
  readonly #byCode: Map<string, SeatDefinition>;

  constructor(
    readonly layout: SeatLayout,
    private readonly tokenSecret: string
  ) {
    this.#byCode = new Map(layout.seats.map((seat) => [seat.code, seat]));
  }

  has(seatCode: string) {
    return this.#byCode.has(normalizeSeatCode(seatCode));
  }

  normalize(seatCode: string) {
    return normalizeSeatCode(seatCode);
  }

  tokenFor(seatCode: string) {
    const normalized = this.normalize(seatCode);
    if (!this.has(normalized)) throw new Error("존재하지 않는 좌석입니다.");
    return createHmac("sha256", this.tokenSecret)
      .update(normalized)
      .digest("base64url");
  }

  verifyToken(seatCode: string, token: string) {
    try {
      const expected = Buffer.from(this.tokenFor(seatCode));
      const actual = Buffer.from(token);
      return (
        expected.length === actual.length && timingSafeEqual(expected, actual)
      );
    } catch {
      return false;
    }
  }

  resolve(target: ControlTarget | undefined) {
    const selected = this.layout.seats.filter((seat) => {
      if (!seat.enabled) return false;
      if (!target || target.type === "ALL") return true;
      if (target.type === "SEATS") {
        const requested = new Set(
          (target.seatCodes ?? []).map((code) => this.normalize(code))
        );
        return requested.has(seat.code);
      }
      if (target.type === "ROW") return seat.row === target.row;
      if (target.type === "COLUMN") return seat.column === target.column;
      if (target.type === "RECT") {
        return (
          seat.row >= (target.fromRow ?? 0) &&
          seat.row <= (target.toRow ?? this.layout.rows - 1) &&
          seat.column >= (target.fromColumn ?? 0) &&
          seat.column <= (target.toColumn ?? this.layout.columns - 1)
        );
      }
      return false;
    });
    return selected.map(({ code }) => code);
  }

  definitions(seatCodes: string[]) {
    return seatCodes
      .map((seatCode) => this.#byCode.get(this.normalize(seatCode)))
      .filter((seat): seat is SeatDefinition => Boolean(seat));
  }
}
