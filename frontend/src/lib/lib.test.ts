import { sessionStore, storedToken } from "./api";
import { TEST_SET_COLUMNS } from "./catalog";
import { checkTestSet, parseCsv } from "./csv";
import { bytes, clock, date, dateTime, hhmmToMinutes, metric, shortDateTime } from "./format";
import { decodePolyline } from "./polyline";

describe("decodePolyline", () => {
  it("decodes the reference example of the encoding", () => {
    expect(decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@")).toEqual([
      [38.5, -120.2],
      [40.7, -120.95],
      [43.252, -126.453],
    ]);
  });
});

describe("parseCsv", () => {
  it("handles quotes, doubled quotes, CRLF and a byte order mark", () => {
    expect(parseCsv('﻿name,address\r\n"Bến Thành","1 ""Lê Lợi"", Q1"\r\n\r\nChợ Lớn,\n')).toEqual([
      ["name", "address"],
      ["Bến Thành", '1 "Lê Lợi", Q1'],
      ["Chợ Lớn", ""],
    ]);
  });
});

describe("checkTestSet", () => {
  const header = TEST_SET_COLUMNS.join(",");
  const row = (trip: string, label: number) => `${trip},01,0,5,1200,7,2,450,18.5,${label}`;

  it("accepts a valid file and counts trips and routes", () => {
    const result = checkTestSet([header, row("t1", 4.5), row("t2", 9)].join("\n"));
    expect(result.valid).toBe(true);
    expect(result.rowCount).toBe(2);
    expect(result.tripCount).toBe(2);
    expect(result.routeCount).toBe(1);
  });

  it("reports missing columns", () => {
    const result = checkTestSet("trip_id,route_id\nt1,01\nt2,01");
    expect(result.valid).toBe(false);
    expect(result.checks[1].passed).toBe(false);
    expect(result.checks[1].detail).toContain("minutes_to_arrival");
  });

  it("rejects labels without variance and duplicate rows", () => {
    const result = checkTestSet([header, row("t1", 5), row("t1", 5)].join("\n"));
    expect(result.valid).toBe(false);
    expect(result.checks[2].passed).toBe(false);
    expect(result.checks[3].detail).toContain("1 bản ghi trùng");
  });
});

describe("format", () => {
  it("formats metrics, sizes and times and guards invalid dates", () => {
    expect(metric(1.234)).toBe("1.23");
    expect(metric(null)).toBe("—");
    expect(bytes(2_516_582)).toBe("2,4 MB");
    expect(hhmmToMinutes("05:30")).toBe(330);
    expect(clock("not-a-date")).toBe("—");
    expect(dateTime("not-a-date")).toBe("—");
    expect(shortDateTime("not-a-date")).toBe("—");
    expect(date("not-a-date")).toBe("—");
  });
});

describe("sessionStore & storedToken", () => {
  afterEach(() => {
    sessionStore.clear();
  });

  it("drops expired tokens automatically", () => {
    sessionStore.write({ accessToken: "expired-jwt", expiresAt: "2020-01-01T00:00:00Z" });
    expect(storedToken()).toBeNull();
  });

  it("keeps valid tokens even when sessionStorage throws (private mode fallback)", () => {
    const setSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("QuotaExceededError");
    });
    const getSpy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("SecurityError");
    });
    try {
      sessionStore.write({ accessToken: "mem-jwt", expiresAt: "2099-01-01T00:00:00Z" });
      expect(storedToken()).toBe("mem-jwt");
    } finally {
      setSpy.mockRestore();
      getSpy.mockRestore();
    }
  });
});
