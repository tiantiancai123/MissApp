import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
const m = vi.hoisted(() => ({
  compress: vi.fn(),
  read: vi.fn(),
  clean: vi.fn(),
}));
vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("expo-file-system", () => ({
  readAsStringAsync: m.read,
  deleteAsync: m.clean,
  EncodingType: { Base64: "base64" },
}));
vi.mock("./imageCompress", () => ({ compressImageForUpload: m.compress }));
import { uploadImagePair } from "./uploadImagePair";
beforeEach(() => {
  vi.clearAllMocks();
  m.compress.mockReset();
  m.compress
    .mockResolvedValueOnce({ uri: "file:///full.jpg" })
    .mockResolvedValueOnce({ uri: "file:///small.jpg" });
  m.read.mockResolvedValue("YWJj");
  m.clean.mockResolvedValue(undefined);
});
function storage(fail = false) {
  const upload = vi
    .fn()
    .mockResolvedValueOnce({ error: null })
    .mockResolvedValueOnce({ error: fail ? new Error("upload failed") : null });
  const remove = vi.fn(async () => ({ error: null }));
  const client = {
    storage: { from: () => ({ upload, remove }) },
  } as unknown as SupabaseClient;
  return { client, upload, remove };
}
describe("paired image upload", () => {
  it("creates a 512px avatar and a 128px thumbnail before returning a URL path", async () => {
    const { client, upload, remove } = storage();
    expect(
      await uploadImagePair(
        client,
        "avatars",
        "u/avatar",
        "file:///source.jpg",
        true,
      ),
    ).toEqual({ full: "u/avatar__full.jpg", thumb: "u/avatar__thumb.jpg" });
    expect(m.compress).toHaveBeenNthCalledWith(
      1,
      "file:///source.jpg",
      expect.objectContaining({ maxDim: 512, square: true, required: true }),
    );
    expect(m.compress).toHaveBeenNthCalledWith(
      2,
      "file:///full.jpg",
      expect.objectContaining({ maxDim: 128 }),
    );
    expect(upload).toHaveBeenCalledTimes(2);
    expect(remove).not.toHaveBeenCalled();
    expect(m.clean).toHaveBeenCalledTimes(2);
  });
  it("rolls back both reserved keys if the thumbnail fails to upload", async () => {
    const { client, remove } = storage(true);
    await expect(
      uploadImagePair(client, "post-images", "u/post/0", "file:///source.jpg"),
    ).rejects.toThrow("upload failed");
    expect(remove).toHaveBeenCalledWith([
      "u/post/0__full.jpg",
      "u/post/0__thumb.jpg",
    ]);
  });
  it("cleans local files and makes no uploads when thumbnail compression fails", async () => {
    m.compress
      .mockReset()
      .mockResolvedValueOnce({ uri: "file:///full.jpg" })
      .mockRejectedValueOnce(new Error("bad image"));
    const { client, upload } = storage();
    await expect(
      uploadImagePair(
        client,
        "avatars",
        "u/avatar",
        "file:///source.jpg",
        true,
      ),
    ).rejects.toThrow("bad image");
    expect(upload).not.toHaveBeenCalled();
    expect(m.clean).toHaveBeenCalledWith("file:///full.jpg", {
      idempotent: true,
    });
  });
});
