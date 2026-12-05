import { describe, expect, it } from "vitest";
import { imagePaths, imageDeletionPaths, thumbnailUrl } from "./imageVariants";
describe("image variants", () => {
  it("uses separate files, with both removed on deletion", () => {
    const paths = imagePaths("user/post/0");
    expect(imageDeletionPaths(paths.full)).toEqual([paths.full, paths.thumb]);
    expect(
      thumbnailUrl(
        "https://api.saoirse.asia/storage/v1/object/public/post-images/" +
          paths.full,
      ),
    ).toContain(paths.thumb);
  });
  it("does not guess thumbnails for legacy, external, local or signed images", () => {
    for (const uri of [
      "https://api.saoirse.asia/storage/v1/object/public/avatars/user/old.jpg",
      "https://example.test/user__full.jpg",
      "file:///user__full.jpg",
      "https://api.saoirse.asia/storage/v1/object/sign/avatars/user__full.jpg?token=abc",
    ])
      expect(thumbnailUrl(uri)).toBe(uri);
    expect(imageDeletionPaths("user/old.jpg")).toEqual(["user/old.jpg"]);
  });
});
