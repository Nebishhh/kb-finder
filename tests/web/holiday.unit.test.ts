import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import GatePage from "@/app/gate/page";
import { HolidayArt, HolidayGreeting } from "@/app/holiday";
import RootLayout from "@/app/layout";
import SearchClient from "@/app/search-client";
import {
  HOLIDAY_GREETINGS,
  HOLIDAY_IDS,
  activeHolidayId,
  easterSunday,
  getHoliday,
  parseHolidayParam,
  thanksgivingDay,
  type HolidayId,
} from "@/lib/holiday";

// Offline: no DOM. Dates are built from local parts (month is 1-12 here), so
// the tests do not depend on the machine's time zone.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("next/font/google", () => ({
  Atkinson_Hyperlegible_Next: () => ({ variable: "font-sans" }),
}));

const ROOT = join(__dirname, "..", "..");

function on(year: number, month: number, day: number, h = 12, m = 0, s = 0): Date {
  return new Date(year, month - 1, day, h, m, s);
}

function idOn(year: number, month: number, day: number): HolidayId | null {
  return getHoliday(on(year, month, day))?.id ?? null;
}

describe("Easter Sunday", () => {
  it.each([
    [2008, 3, 23], // early
    [2024, 3, 31],
    [2025, 4, 20],
    [2026, 4, 5],
    [2027, 3, 28],
    [2038, 4, 25], // latest possible
  ])("%i is %i/%i", (year, month, day) => {
    expect(easterSunday(year)).toEqual({ month, day });
  });
});

describe("Easter window: Good Friday through Easter Sunday", () => {
  it.each([
    [2025, 4, 17, null], // Thursday before
    [2025, 4, 18, "easter"], // Good Friday
    [2025, 4, 19, "easter"],
    [2025, 4, 20, "easter"], // Easter Sunday
    [2025, 4, 21, null], // Monday after
    [2026, 4, 2, null],
    [2026, 4, 3, "easter"],
    [2026, 4, 5, "easter"],
    [2026, 4, 6, null],
    [2024, 3, 29, "easter"], // Good Friday 2024
  ] as const)("%i-%i-%i is %s", (year, month, day, expected) => {
    expect(idOn(year, month, day)).toBe(expected);
  });
});

describe("Thanksgiving: the fourth Thursday of November", () => {
  it.each([
    [2023, 23],
    [2024, 28], // latest possible
    [2025, 27],
    [2026, 26],
    [2029, 22], // earliest possible
  ])("%i is Nov %i", (year, day) => {
    expect(thanksgivingDay(year)).toBe(day);
    expect(on(year, 11, day).getDay()).toBe(4);
  });
});

describe("Thanksgiving window: Monday through Sunday of that week", () => {
  it.each([
    [2026, 11, 22, null], // Sunday before
    [2026, 11, 23, "thanksgiving"], // Monday
    [2026, 11, 29, "thanksgiving"], // Sunday
    [2026, 11, 30, null],
    [2024, 11, 24, null],
    [2024, 11, 25, "thanksgiving"],
    [2024, 12, 1, "thanksgiving"], // the Sunday crosses into December
    [2024, 12, 2, null],
    [2029, 11, 18, null],
    [2029, 11, 19, "thanksgiving"],
    [2029, 11, 25, "thanksgiving"],
    [2029, 11, 26, null],
  ] as const)("%i-%i-%i is %s", (year, month, day, expected) => {
    expect(idOn(year, month, day)).toBe(expected);
  });
});

describe("fixed windows: start and end edges", () => {
  it.each([
    [2026, 12, 19, null],
    [2026, 12, 20, "christmas"], // Christmas start
    [2026, 12, 29, "christmas"], // Christmas end
    [2026, 12, 30, "newyears"], // New Year's start
    [2027, 1, 6, "newyears"], // New Year's end
    [2027, 1, 7, null],
    [2026, 10, 24, null],
    [2026, 10, 25, "halloween"], // Halloween start
    [2026, 10, 31, "halloween"], // Halloween end
    [2026, 11, 1, null],
  ] as const)("%i-%i-%i is %s", (year, month, day, expected) => {
    expect(idOn(year, month, day)).toBe(expected);
  });
});

describe("the year boundary", () => {
  it("Dec 31 and Jan 1 are both New Year's", () => {
    expect(idOn(2025, 12, 31)).toBe("newyears");
    expect(idOn(2026, 1, 1)).toBe("newyears");
  });

  it("goes from the end of Jan 6 to null at midnight", () => {
    expect(getHoliday(on(2026, 1, 6, 23, 59, 59))?.id).toBe("newyears");
    expect(getHoliday(on(2026, 1, 7, 0, 0, 0))).toBeNull();
  });

  it("starts at midnight on Dec 30", () => {
    expect(getHoliday(on(2026, 12, 29, 23, 59, 59))?.id).toBe("christmas");
    expect(getHoliday(on(2026, 12, 30, 0, 0, 0))?.id).toBe("newyears");
  });
});

describe("ordinary days", () => {
  it.each([
    [2026, 6, 15],
    [2026, 2, 14],
    [2026, 11, 1],
    [2026, 12, 19],
    [2028, 2, 29],
  ])("%i-%i-%i is null", (year, month, day) => {
    expect(getHoliday(on(year, month, day))).toBeNull();
  });

  it("an invalid date is null", () => {
    expect(getHoliday(new Date(Number.NaN))).toBeNull();
  });
});

describe("whole-year scan", () => {
  // Days of each holiday inside one calendar year.
  const EXPECTED: Record<HolidayId, number> = {
    newyears: 8, // Jan 1-6 and Dec 30-31
    christmas: 10, // Dec 20-29
    halloween: 7, // Oct 25-31
    easter: 3, // Good Friday - Easter Sunday
    thanksgiving: 7, // Monday - Sunday
  };

  it.each([2024, 2025, 2026, 2027, 2028, 2029, 2030])("%i has the expected days", (year) => {
    const counts: Record<HolidayId, number> = {
      newyears: 0,
      christmas: 0,
      halloween: 0,
      easter: 0,
      thanksgiving: 0,
    };
    for (let d = on(year, 1, 1); d.getFullYear() === year; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 12)) {
      const holiday = getHoliday(d);
      if (holiday !== null) counts[holiday.id] += 1;
    }
    expect(counts).toEqual(EXPECTED);
  });
});

describe("greetings", () => {
  it("are the approved lines", () => {
    expect(HOLIDAY_GREETINGS).toEqual({
      newyears: "Happy New Year",
      christmas: "Happy Holidays",
      halloween: "Happy Halloween",
      easter: "Happy Easter",
      thanksgiving: "Happy Thanksgiving",
    });
    expect(getHoliday(on(2026, 12, 25))).toEqual({ id: "christmas", greeting: "Happy Holidays" });
  });
});

describe("?holiday= preview", () => {
  it.each(HOLIDAY_IDS)("previews %s", (id) => {
    expect(parseHolidayParam(`?holiday=${id}`)).toBe(id);
  });

  it("matches in lowercase", () => {
    expect(parseHolidayParam("?holiday=Easter")).toBe("easter");
    expect(parseHolidayParam("?holiday=HALLOWEEN")).toBe("halloween");
  });

  it.each(["", "?holiday=", "?holiday=valentines", "?holiday=easter%20", "?other=easter", "?holiday=new-years"])(
    "ignores %j",
    (search) => {
      expect(parseHolidayParam(search)).toBeNull();
    },
  );

  it("ignores other keys", () => {
    expect(parseHolidayParam("?a=1&holiday=christmas&b=2")).toBe("christmas");
  });

  it("wins over the date, and the date applies without it", () => {
    expect(activeHolidayId("?holiday=halloween", on(2026, 6, 15))).toBe("halloween");
    expect(activeHolidayId("?holiday=nope", on(2026, 12, 25))).toBe("christmas");
    expect(activeHolidayId("", on(2026, 6, 15))).toBeNull();
  });
});

describe("markup before the browser's date is known", () => {
  it("renders an empty reserved greeting with no holiday and no art", () => {
    expect(renderToStaticMarkup(createElement(HolidayGreeting))).toBe(
      '<p class="holiday-greeting"></p>',
    );
    expect(renderToStaticMarkup(createElement(HolidayArt))).toBe("");
  });

  it("puts the greeting first in the intro on the login and search pages", () => {
    const pages = [
      renderToStaticMarkup(GatePage()),
      renderToStaticMarkup(createElement(SearchClient, { mode: "lexical" })),
    ];
    for (const html of pages) {
      expect(html).toContain(
        '<div class="intro"><p class="holiday-greeting"></p><h1>From a messy issue to the closest article.</h1>',
      );
    }
  });

  it("adds no data-holiday and no script to the layout", () => {
    const html = renderToStaticMarkup(
      RootLayout({ params: Promise.resolve({}), children: createElement("main") }),
    );
    expect(html).not.toContain("data-holiday");
    expect(html).not.toContain("holiday-art");
    expect(html.match(/<script/gi)).toHaveLength(1);
  });
});

describe("globals.css holiday rules", () => {
  const css = readFileSync(join(ROOT, "app", "globals.css"), "utf8");
  const SIDES = ["left", "right"] as const;
  const THEMES = ["light", "dark"] as const;
  // Kind, folder, image size, file cap (bytes).
  const KINDS = [
    { kind: "panel", dir: "panels", width: 1920, height: 1080, maxBytes: 260_000 },
    { kind: "strip", dir: "strips", width: 2048, height: 360, maxBytes: 80_000 },
  ] as const;
  const DARK_MEDIA = "@media (prefers-color-scheme: dark) {";

  function escape(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  // The declarations of the first rule with exactly this selector, from the
  // given start offset.
  function ruleBody(selector: string, from = 0): string {
    const start = css.indexOf(`${selector} {`, from);
    expect(start, selector).toBeGreaterThan(-1);
    return css.slice(start, css.indexOf("}", start));
  }

  function artImage(dir: string, id: HolidayId, side: string, theme: string): string {
    return `background-image: url("./holiday/${dir}/${id}-${side}-${theme}.webp");`;
  }

  // Light, saved-dark and system-dark rules for one selector.
  function threeForms(selector: string): [string, string, string] {
    return [
      ruleBody(selector),
      ruleBody(`:root[data-theme="dark"] ${selector}`),
      ruleBody(`:root:not([data-theme]) ${selector}`, css.lastIndexOf(DARK_MEDIA)),
    ];
  }

  function color(body: string): string {
    const match = body.match(/color: (#[0-9a-f]{6});/);
    expect(match, body).not.toBeNull();
    return match![1];
  }

  function luminance(hex: string): number {
    const channel = (i: number) => {
      const v = parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  }

  function contrast(a: string, b: string): number {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  }

  // Width, height and alpha from an extended (VP8X) WebP header.
  function webpHeader(path: string): { width: number; height: number; alpha: boolean } {
    const bytes = readFileSync(path);
    expect(bytes.toString("ascii", 0, 4)).toBe("RIFF");
    expect(bytes.toString("ascii", 8, 12)).toBe("WEBP");
    expect(bytes.toString("ascii", 12, 16)).toBe("VP8X");
    return {
      width: 1 + bytes.readUIntLE(24, 3),
      height: 1 + bytes.readUIntLE(27, 3),
      alpha: (bytes[20] & 0x10) !== 0,
    };
  }

  // clamp(MINpx, Nvh, MAXpx) of a piece's --art-height.
  function heightClamp(selector: string): { min: number; vh: number; max: number } {
    const match = ruleBody(selector).match(/--art-height: clamp\((\d+)px, (\d+)vh, (\d+)px\);/);
    expect(match, selector).not.toBeNull();
    return { min: Number(match![1]), vh: Number(match![2]), max: Number(match![3]) };
  }

  function heightAt(c: { min: number; vh: number; max: number }, screen: number): number {
    return Math.min(c.max, Math.max(c.min, (c.vh / 100) * screen));
  }

  describe.each(KINDS)("$kind images", ({ kind, dir, width, height, maxBytes }) => {
    it.each(HOLIDAY_IDS)("%s has both sides in light and dark, in both dark selector forms", (id) => {
      for (const side of SIDES) {
        const [light, savedDark, systemDark] = threeForms(
          `.holiday-${kind}.holiday-art--${side}[data-holiday="${id}"]`,
        );
        expect(light).toContain(artImage(dir, id, side, "light"));
        expect(savedDark).toContain(artImage(dir, id, side, "dark"));
        expect(systemDark).toContain(artImage(dir, id, side, "dark"));
      }
    });

    it.each(HOLIDAY_IDS)(`%s files are ${width}x${height} WebP with alpha, at most ${maxBytes} bytes`, (id) => {
      for (const side of SIDES) {
        for (const theme of THEMES) {
          const path = join(ROOT, "app", "holiday", dir, `${id}-${side}-${theme}.webp`);
          expect(existsSync(path), path).toBe(true);
          expect(webpHeader(path), path).toEqual({ width, height, alpha: true });
          expect(statSync(path).size, path).toBeLessThanOrEqual(maxBytes);
        }
      }
    });
  });

  it.each(HOLIDAY_IDS)("%s greeting colors pass 4.5:1 against the page in light and dark", (id) => {
    const canvasLight = color(ruleBody(":root").replace("--canvas:", "color:"));
    const canvasDark = color(ruleBody(':root[data-theme="dark"]').replace("--canvas:", "color:"));
    const [light, savedDark, systemDark] = threeForms(`.holiday-greeting[data-holiday="${id}"]`);
    expect(contrast(color(light), canvasLight)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(color(savedDark), canvasDark)).toBeGreaterThanOrEqual(4.5);
    expect(color(systemDark)).toBe(color(savedDark));
  });

  it("keeps the greeting line the same height as before", () => {
    const greeting = ruleBody(".holiday-greeting");
    expect(greeting).toContain("min-height: 25.5px;");
    expect(greeting).toContain("line-height: 25.5px;");
    expect(greeting).toContain("font-size: 21px;");
    expect(greeting).toContain("font-weight: 600;");
  });

  it("starts the art exactly at the column edge, anchored at the inner edge, never upscaled", () => {
    const art = ruleBody(".holiday-art");
    expect(art).not.toContain("--art-gap");
    expect(art).toContain("display: none;");
    expect(art).toContain("position: absolute;");
    expect(art).toContain("width: calc(50% - var(--content) / 2);");
    expect(art).toContain("background-size: auto 100%;");
    const left = ruleBody(".holiday-art--left");
    expect(left).toContain("right: calc(50% + var(--content) / 2);");
    expect(left).toContain("background-position: right top;");
    const right = ruleBody(".holiday-art--right");
    expect(right).toContain("left: calc(50% + var(--content) / 2);");
    expect(right).toContain("background-position: left top;");
  });

  // The rule body ends at the first "}", so read the mask up to its ";".
  function maskOf(selector: string): string {
    const start = css.indexOf(`${selector} {`);
    expect(start, selector).toBeGreaterThan(-1);
    const from = css.indexOf("mask-image:", start);
    return css.slice(from, css.indexOf(";", from) + 1).replace(/\s+/g, " ");
  }

  it.each([
    [".holiday-art--left", "left"],
    [".holiday-art--right", "right"],
  ])("%s fades in along an S-curve from transparent at the column edge, over 30%% (at most 200px)", (selector, dir) => {
    expect(ruleBody(".holiday-art")).toContain("--art-fade: min(200px, 30%);");
    expect(maskOf(selector)).toBe(
      `mask-image: linear-gradient( to ${dir}, transparent 0, ` +
        "rgb(0 0 0 / 0.156) calc(var(--art-fade) * 0.25), " +
        "rgb(0 0 0 / 0.5) calc(var(--art-fade) * 0.5), " +
        "rgb(0 0 0 / 0.844) calc(var(--art-fade) * 0.75), " +
        "#000 var(--art-fade) );",
    );
  });

  it("puts the panel at the top and the strip at the bottom of the page", () => {
    expect(ruleBody("body")).toContain("position: relative;");
    const panel = ruleBody(".holiday-panel");
    expect(panel).toContain("top: 0;");
    expect(panel).toContain("height: var(--art-height);");
    expect(panel).toContain("max-width: calc(var(--art-height) * 16 / 9);");
    const strip = ruleBody(".holiday-strip");
    expect(strip).toContain("bottom: 0;");
    expect(strip).toContain("height: var(--art-height);");
    expect(strip).toContain("max-width: calc(var(--art-height) * 256 / 45);");
  });

  it("sizes from the screen height and never above the images' own height", () => {
    expect(heightClamp(".holiday-panel")).toEqual({ min: 360, vh: 60, max: 1080 });
    expect(heightClamp(".holiday-strip")).toEqual({ min: 96, vh: 18, max: 360 });
  });

  it.each([
    [1120, 630],
    [1280, 800],
    [1920, 1080],
    [2560, 1440],
    [3440, 1440],
    [3072, 1728],
    [3840, 2160],
  ])("covers the full width per side at %ix%i without upscaling", (width, height) => {
    const perSide = (width - 640) / 2;
    for (const { kind, width: imageWidth, height: imageHeight } of KINDS) {
      const drawnHeight = heightAt(heightClamp(`.holiday-${kind}`), height);
      expect(drawnHeight, kind).toBeLessThanOrEqual(imageHeight);
      expect(drawnHeight * (imageWidth / imageHeight), `${kind} drawn width`).toBeGreaterThanOrEqual(perSide);
    }
  });

  it("keeps the panel and the strip apart on every screen that shows both", () => {
    const panel = heightClamp(".holiday-panel");
    const strip = heightClamp(".holiday-strip");
    expect(panel.vh + strip.vh).toBeLessThanOrEqual(80);
    for (let screen = 600; screen <= 2400; screen += 10) {
      expect(screen - heightAt(panel, screen) - heightAt(strip, screen), `${screen}px tall`).toBeGreaterThanOrEqual(100);
    }
  });

  it("shows panels from 1120px wide and strips only from 600px tall", () => {
    expect(css).toMatch(
      new RegExp(`${escape("@media (min-width: 1120px) {")}\\s*${escape(".holiday-panel {")}\\s*display: block;`),
    );
    expect(css).toMatch(
      new RegExp(
        `${escape("@media (min-width: 1120px) and (min-height: 600px) {")}\\s*${escape(".holiday-strip {")}\\s*display: block;`,
      ),
    );
  });

  it("has no wash left", () => {
    expect(css).not.toContain("holiday-wash");
    expect(css).not.toContain("./holiday/washes/");
  });

  it("animates only without a reduced-motion preference", () => {
    const motion = css.indexOf("@media (prefers-reduced-motion: no-preference) {\n  .holiday-art,");
    expect(motion).toBeGreaterThan(-1);
    expect(css.match(/animation: holiday-fade/g)).toHaveLength(1);
  });
});
