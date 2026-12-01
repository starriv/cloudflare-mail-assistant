try {
  const scheme = localStorage.getItem("color-scheme");
  if (scheme === "light" || scheme === "dark") {
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) meta.setAttribute("content", scheme);
  }
} catch {}
