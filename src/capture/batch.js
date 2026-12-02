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
  const downloadAll = dialog.querySelector(".download-all");
  let closed = false;
  async function startDownloads() {
    downloadAll.disabled = true;
    for (const link of anchors) {
      if (closed) return;
      link.click();
      // Space out requests so browsers can enqueue each numbered image.
      await new Promise((resolve) => window.setTimeout(resolve, 350));
    }
    if (!closed) downloadAll.disabled = false;
  }
  downloadAll.disabled = false;
  downloadAll.addEventListener("click", startDownloads);
  dialog.addEventListener(
    "close",
    () => {
      closed = true;
      downloadAll.removeEventListener("click", startDownloads);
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
