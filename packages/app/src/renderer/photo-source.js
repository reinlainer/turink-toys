'use strict';

// Photos for the preview, the viewer and a comparison. Each is shown from a
// copy about the size it takes up on the screen, and from its own pixels once
// it is zoomed in beyond what the copy holds. Decoding a whole camera photo
// takes long enough to be felt on every turn of a page.

(function (root) {
  const fileURL = (file) => `turink-image://f/${encodeURIComponent(file)}`;

  async function decoded(url) {
    const img = new Image();
    img.draggable = false;
    img.alt = '';
    img.src = url;
    // Decoded ahead, so it appears at once and without holding up the page.
    await img.decode();
    return img;
  }

  // { file, img, width, height, pixels }: width and height are the photo's own,
  // pixels is how many the longer side of img holds. Null when it cannot be
  // read. wanted is how many are needed; leave it out for all of them.
  async function open(file, wanted = Infinity) {
    const copy = Number.isFinite(wanted) ? await window.turink.photo(file, Math.ceil(wanted)) : null;
    try {
      const img = await decoded(copy ? copy.url : fileURL(file));
      const width = copy ? copy.width : img.naturalWidth;
      const height = copy ? copy.height : img.naturalHeight;
      return { file, img, width, height, pixels: copy ? copy.pixels : Math.max(width, height) };
    } catch {
      return null;
    }
  }

  // The longer side of a window in device pixels: enough for any photo fitted
  // into it.
  const sideOf = (size) => Math.max(size.width, size.height) * (window.devicePixelRatio || 1);

  // The same for the viewer as it opens, before it has its size. The preview
  // uses the same copy, so a photo seen there is ready for the viewer.
  const openingSide = () => sideOf({ width: window.screen.availWidth * 0.8, height: window.screen.availHeight * 0.8 });

  // Has the copy made without showing it.
  const prepare = (file) => window.turink.photo(file, Math.ceil(openingSide())).catch(() => {});

  // Whether a photo shown at this scale has more to show than was read, and how
  // much. A little less is not visible.
  function lacking(photo, scale) {
    const longer = Math.max(photo.width, photo.height);
    if (photo.pixels >= longer) return 0;
    const needed = Math.min(longer, longer * scale * (window.devicePixelRatio || 1));
    return needed > photo.pixels * 1.05 ? needed : 0;
  }

  // Reads a sharper copy once zooming has paused, and hands it over if it is
  // still wanted. One is kept per place a photo is shown.
  const PAUSE = 160;
  function sharpener(onSharper) {
    let timer = null;
    let turn = 0;
    let reading = null;
    return {
      check(photo, scale) {
        clearTimeout(timer);
        if (!photo || !lacking(photo, scale)) return;
        timer = setTimeout(async () => {
          const wanted = lacking(photo, scale);
          if (reading && reading.photo === photo && reading.wanted >= wanted) return;
          const mine = ++turn;
          reading = { photo, wanted };
          const sharper = await open(photo.file, wanted);
          if (mine !== turn) return;
          reading = null;
          if (sharper && sharper.pixels > photo.pixels) onSharper(photo, sharper);
        }, PAUSE);
      },
      stop() {
        clearTimeout(timer);
        turn += 1;
        reading = null;
      },
    };
  }

  const api = { fileURL, open, prepare, sideOf, openingSide, lacking, sharpener };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TurinkPhotos = api;
})(this);
