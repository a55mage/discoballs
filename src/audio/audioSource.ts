/**
 * Turns the reply of the Rust audio commands into a URL for the <audio> element.
 * Layout: audio bytes, MIME type, one byte with the length of the MIME type (`with_mime_trailer` in main.rs).
 */
export function createAudioSource(reply: ArrayBuffer | ArrayLike<number>): string {
  const bytes = new Uint8Array(reply);
  const mimeEnd = bytes.length - 1;
  const mimeStart = mimeEnd - (bytes[mimeEnd] ?? 0);
  if (mimeStart <= 0) {
    throw new Error("The audio file is empty.");
  }
  const type = new TextDecoder().decode(bytes.subarray(mimeStart, mimeEnd));
  return URL.createObjectURL(new Blob([bytes.subarray(0, mimeStart)], { type }));
}

/** Frees the memory of a source that is no longer played. */
export function releaseAudioSource(src: string): void {
  if (src.startsWith("blob:")) {
    URL.revokeObjectURL?.(src);
  }
}
