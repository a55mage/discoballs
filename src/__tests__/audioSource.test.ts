import { afterEach, describe, expect, it, vi } from "vitest";
import { createAudioSource, releaseAudioSource } from "../audio/audioSource";

const reply = (audio: number[], mime: string) =>
  new Uint8Array([...audio, ...new TextEncoder().encode(mime), mime.length]).buffer;

describe("audio source", () => {
  const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
  afterEach(() => {
    URL.createObjectURL = original.create;
    URL.revokeObjectURL = original.revoke;
  });

  it("splits the audio from its MIME type", () => {
    const create = vi.fn((_blob: Blob) => "blob:track");
    URL.createObjectURL = create as typeof URL.createObjectURL;
    expect(createAudioSource(reply([1, 2, 3], "audio/flac"))).toBe("blob:track");
    const blob = create.mock.calls[0]![0];
    expect(blob.type).toBe("audio/flac");
    expect(blob.size).toBe(3);
  });

  it("rejects a file without audio", () => {
    expect(() => createAudioSource(reply([], "audio/flac"))).toThrow("empty");
  });

  it("only frees blob sources", () => {
    const revoke = vi.fn();
    URL.revokeObjectURL = revoke;
    releaseAudioSource("");
    releaseAudioSource("data:audio/mpeg;base64,AA==");
    expect(revoke).not.toHaveBeenCalled();
    releaseAudioSource("blob:track");
    expect(revoke).toHaveBeenCalledWith("blob:track");
  });
});
