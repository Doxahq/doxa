import { describe, expect, test } from "vitest"

import { readImageSize, svgSize } from "~/lib/dashboard/image-size"

describe("image size of a logo file", () => {
  test("an SVG gives the size of its viewBox before its width and height", () => {
    expect(svgSize('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 80" width="30" height="30"></svg>')).toEqual({ width: 300, height: 80 })
    expect(svgSize('<svg width="120px" height="40px"></svg>')).toEqual({ width: 120, height: 40 })
  })

  test("an SVG without a size, or with a size of zero, gives none", () => {
    expect(svgSize("<svg></svg>")).toBeNull()
    expect(svgSize('<svg viewBox="0 0 0 0"></svg>')).toBeNull()
    expect(svgSize("not a drawing")).toBeNull()
  })

  test("reads an SVG file from its text", async () => {
    const file = new Blob(['<svg viewBox="0 0 200 50"></svg>'], { type: "image/svg+xml" })
    expect(await readImageSize(file)).toEqual({ width: 200, height: 50 })
  })
})
