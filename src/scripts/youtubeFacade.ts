/**
 * Swaps a `.youtube-facade` (a picture and a play button) for the player when
 * the button is pressed. YouTube's player is over a megabyte, so it is not
 * fetched before it is wanted. Used by our own posts (PostEmbed.astro) and by
 * WordPress ones (`processRawWordPressHTML`).
 *
 * Listens on the document, once: a module does not run twice.
 */
document.addEventListener(
  'click',
  (e) => {
    const button = (e.target as Element).closest<HTMLButtonElement>(
      '.youtube-play-btn'
    );
    const videoId = button?.dataset.videoid;
    const container = button?.closest<HTMLElement>('.youtube-facade');
    if (!videoId || !container) return;

    const iframe = document.createElement('iframe');
    iframe.src = `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1`;
    iframe.title = 'YouTube video player';
    iframe.setAttribute(
      'allow',
      'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture'
    );
    iframe.setAttribute('allowfullscreen', '');
    iframe.style.cssText =
      'position:absolute;inset:0;width:100%;height:100%;border:none;';

    container.innerHTML = '';
    container.appendChild(iframe);
    iframe.focus();
  },
  { passive: true }
);

// A module, so that it can be imported for its effect alone.
export {};
