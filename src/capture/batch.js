export async function chooseImageFolder() {
  if (typeof window.showDirectoryPicker !== "function") return null;
  let parent;
  try {
    parent = await window.showDirectoryPicker({
      id: "x-capture",
      mode: "readwrite",
    });
  } catch (error) {
    if (error.name === "SecurityError" || error.name === "NotAllowedError")
      return null;
    throw error;
  }
  // Separate repeated or concurrent exports so existing images are preserved.
  const name = `X Capture ${new Date().toISOString().slice(0, 10)} ${crypto.randomUUID()}`;
  return parent.getDirectoryHandle(name, { create: true });
}

export async function writeBatchImage(folder, filename, blob) {
  const file = await folder.getFileHandle(filename, { create: true });
  try {
    await blob.stream().pipeTo(await file.createWritable());
  } catch (error) {
    await folder.removeEntry(filename).catch(() => {});
    throw error;
  }
}

export function showImageDownloads(dialog, entries) {
  const links = dialog.querySelector(".image-download-links");
  const anchors = entries.map(({ name, input }) => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(input);
    link.download = name;
    link.textContent = name;
    return link;
  });
  links.replaceChildren(...anchors);
  dialog.addEventListener(
    "close",
    () => {
      links.replaceChildren();
      // Give a download started just before closing time to acquire its Blob.
      window.setTimeout(
        () => anchors.forEach((link) => URL.revokeObjectURL(link.href)),
        60000,
      );
    },
    { once: true },
  );
  dialog.showModal();
}
