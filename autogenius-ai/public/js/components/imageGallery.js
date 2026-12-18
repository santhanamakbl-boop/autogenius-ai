import { api } from '../api.js';

export const IMAGE_ANGLES = [
  { key: 'all', label: 'All angles' },
  { key: 'front', label: 'Front' },
  { key: 'rear', label: 'Rear' },
  { key: 'side', label: 'Side' },
  { key: 'exterior', label: 'Exterior' },
  { key: 'interior', label: 'Interior' },
  { key: 'dashboard', label: 'Dashboard' },
  { key: 'seating', label: 'Seating' },
  { key: 'boot', label: 'Boot space' },
  { key: 'detail', label: 'Details' },
];

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildResponsiveSrc(url, width) {
  if (!url) return '';
  if (url.includes('Special:FilePath')) {
    const base = url.split('?')[0];
    return `${base}?width=${width}`;
  }
  return url;
}

export function renderUnavailableMedia(vehicleName, angleLabel = 'photograph', reason = '') {
  return `
    <div class="media-unavailable" role="img" aria-label="${escapeHtml(vehicleName)} ${escapeHtml(angleLabel)} unavailable">
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
        <rect x="3" y="5" width="18" height="14" rx="2"/>
        <circle cx="8.5" cy="10.5" r="1.5"/>
        <path d="M21 15l-5-5L5 19"/>
        <path d="M3 3l18 18"/>
      </svg>
      <strong>Verified ${escapeHtml(angleLabel)} unavailable</strong>
      <span>${escapeHtml(reason || `No verified photo for ${vehicleName} (${angleLabel}) yet. We never display a wrong car.`)}</span>
    </div>
  `;
}

export function renderVehicleImageElement(vehicle, image, { eager = false, clickable = false, showAngle = false } = {}) {
  if (!image || image.verification_status !== 'verified' || !image.image_url) {
    return `<div class="car-media">${renderUnavailableMedia(vehicle.name, image?.image_type || 'photo')}</div>`;
  }

  const src480 = buildResponsiveSrc(image.image_url, 480);
  const src960 = buildResponsiveSrc(image.image_url, 960);
  const src1280 = buildResponsiveSrc(image.image_url, 1280);
  const alt = `${vehicle.name} — ${image.caption || image.image_type}`;

  return `
    <div class="car-media ${clickable ? 'clickable' : ''}" data-image-id="${image.id || ''}" data-vehicle-slug="${escapeHtml(vehicle.slug)}">
      <picture>
        <source srcset="${escapeHtml(src480)} 480w, ${escapeHtml(src960)} 960w, ${escapeHtml(src1280)} 1280w" sizes="(max-width: 640px) 92vw, 340px" />
        <img
          src="${escapeHtml(src960)}"
          alt="${escapeHtml(alt)}"
          loading="${eager ? 'eager' : 'lazy'}"
          decoding="async"
          referrerpolicy="no-referrer"
          data-fallback-name="${escapeHtml(vehicle.name)}"
          data-fallback-angle="${escapeHtml(image.image_type || 'photo')}"
          data-vehicle-slug="${escapeHtml(vehicle.slug)}"
          data-image-id="${image.id || ''}"
        />
      </picture>
      <span class="media-badge">${escapeHtml(image.source_name || 'Verified')}</span>
      ${showAngle ? `<span class="media-angle">${escapeHtml(image.image_type)}</span>` : ''}
    </div>
  `;
}

export function attachBrokenImageHandlers(container) {
  if (!container) return;
  container.querySelectorAll('img[data-fallback-name]').forEach((img) => {
    if (img.dataset.boundFallback) return;
    img.dataset.boundFallback = '1';
    img.addEventListener('error', () => {
      const parent = img.closest('.car-media');
      if (!parent) return;
      const name = img.dataset.fallbackName || 'Vehicle';
      const angle = img.dataset.fallbackAngle || 'photo';
      const slug = img.dataset.vehicleSlug;
      const imageId = img.dataset.imageId;
      parent.classList.remove('clickable');
      parent.innerHTML = renderUnavailableMedia(
        name,
        angle,
        'Image could not be loaded (offline or upstream error). Fallback shown instead of wrong vehicle.'
      );
      if (slug && imageId) {
        api.reportImageStatus(slug, imageId, 'broken').catch(() => {});
      }
    });
  });
}

// Full-screen Lightbox Viewer
let lightboxState = { open: false, vehicle: null, images: [], index: 0, zoomed: false };

export function openLightbox(vehicle, imageId) {
  const verifiedImages = (vehicle.images || []).filter(
    (img) => img.verification_status === 'verified' && img.image_url
  );
  if (!verifiedImages.length) return;

  const idx = Math.max(
    0,
    verifiedImages.findIndex((i) => i.id === imageId)
  );
  lightboxState = { open: true, vehicle, images: verifiedImages, index: idx, zoomed: false };
  renderLightbox();
}

export function closeLightbox() {
  lightboxState.open = false;
  const root = document.getElementById('lightbox-root');
  if (root) root.innerHTML = '';
}

function renderLightbox() {
  const root = document.getElementById('lightbox-root');
  if (!root || !lightboxState.open) return;

  const { vehicle, images, index, zoomed } = lightboxState;
  const current = images[index];
  const fullSrc = buildResponsiveSrc(current.image_url, 1440);

  root.innerHTML = `
    <div class="lightbox-backdrop" role="dialog" aria-modal="true" aria-label="${escapeHtml(vehicle.name)} full-screen photo viewer">
      <div class="lightbox-top">
        <div>
          <strong>${escapeHtml(vehicle.name)}</strong>
          <span class="mut" style="margin-left:8px;text-transform:capitalize">${escapeHtml(current.image_type)} (${index + 1}/${images.length})</span>
        </div>
        <div class="row">
          <button class="btn alt sm" id="lb-zoom">${zoomed ? 'Reset zoom' : 'Zoom'}</button>
          <button class="btn alt sm" id="lb-close" aria-label="Close full-screen viewer">Close (Esc)</button>
        </div>
      </div>

      <div class="lightbox-stage">
        ${images.length > 1 ? '<button class="lightbox-nav prev" id="lb-prev" aria-label="Previous image">&#8249;</button>' : ''}
        <img
          src="${escapeHtml(fullSrc)}"
          alt="${escapeHtml(vehicle.name)} ${escapeHtml(current.image_type)}"
          class="${zoomed ? 'zoomed' : ''}"
          referrerpolicy="no-referrer"
          id="lb-img"
        />
        ${images.length > 1 ? '<button class="lightbox-nav next" id="lb-next" aria-label="Next image">&#8250;</button>' : ''}
      </div>

      <div class="lightbox-foot">
        <span>${escapeHtml(current.caption || '')}</span>
        <span>
          Source: <b>${escapeHtml(current.source_name)}</b>
          ${current.source_url ? ` · <a href="${escapeHtml(current.source_url)}" target="_blank" rel="noopener noreferrer" style="color:var(--ac)">Verify attribution &amp; license</a>` : ''}
        </span>
      </div>
    </div>
  `;

  root.querySelector('#lb-close').onclick = closeLightbox;
  root.querySelector('#lb-zoom').onclick = () => {
    lightboxState.zoomed = !lightboxState.zoomed;
    renderLightbox();
  };
  root.querySelector('#lb-img').onclick = () => {
    lightboxState.zoomed = !lightboxState.zoomed;
    renderLightbox();
  };
  const prevBtn = root.querySelector('#lb-prev');
  const nextBtn = root.querySelector('#lb-next');
  if (prevBtn) {
    prevBtn.onclick = () => {
      lightboxState.index = (index - 1 + images.length) % images.length;
      lightboxState.zoomed = false;
      renderLightbox();
    };
  }
  if (nextBtn) {
    nextBtn.onclick = () => {
      lightboxState.index = (index + 1) % images.length;
      lightboxState.zoomed = false;
      renderLightbox();
    };
  }
}

document.addEventListener('keydown', (e) => {
  if (!lightboxState.open) return;
  if (e.key === 'Escape') closeLightbox();
  if (e.key === 'ArrowLeft') {
    lightboxState.index = (lightboxState.index - 1 + lightboxState.images.length) % lightboxState.images.length;
    lightboxState.zoomed = false;
    renderLightbox();
  }
  if (e.key === 'ArrowRight') {
    lightboxState.index = (lightboxState.index + 1) % lightboxState.images.length;
    lightboxState.zoomed = false;
    renderLightbox();
  }
});
