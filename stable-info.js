/* In-page stable information; no paid Google API request unless configured. */
(() => {
  const details = document.getElementById("stable-info");
  if (!details) return;
  const key = details.dataset.googleApiKey.trim();
  const placeId = details.dataset.placeId;
  const gallery = document.getElementById("stable-photo-gallery");
  const photoStatus = document.getElementById("stable-photo-status");
  const reviews = document.getElementById("stable-review-list");
  const reviewStatus = document.getElementById("stable-review-status");
  let mapsPromise;

  function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    return element;
  }

  function attribution(author) {
    if (!author || !author.displayName) return null;
    let url;
    try { url = new URL(author.uri || ""); } catch (_) {}
    const element = node(url && url.protocol === "https:" ? "a" : "span", author.displayName);
    if (element.tagName === "A") {
      element.href = url.href;
      element.rel = "noopener noreferrer";
    }
    return element;
  }

  function googleMaps() {
    if (mapsPromise) return mapsPromise;
    mapsPromise = new Promise((resolve, reject) => {
      if (window.google && google.maps && google.maps.importLibrary) {
        resolve(google.maps); return;
      }
      const script = document.createElement("script");
      const timer = setTimeout(() => reject(new Error("Google Maps unavailable")), 15000);
      // This callback is unique to this page; the key must be publicly browser-restricted.
      window.dkkStableMapsReady = () => {
        clearTimeout(timer);
        resolve(google.maps);
      };
      script.onerror = () => { clearTimeout(timer); reject(new Error("Unable to load Google Maps")); };
      const url = new URL("https://maps.googleapis.com/maps/api/js");
      url.search = new URLSearchParams({key, v:"weekly", loading:"async", callback:"dkkStableMapsReady"}).toString();
      script.src = url.href;
      script.async = true;
      document.head.appendChild(script);
    });
    return mapsPromise;
  }

  async function googlePhotos() {
    const maps = await googleMaps();
    const {Place} = await maps.importLibrary("places");
    const place = new Place({id:placeId});
    await place.fetchFields({fields:["photos"]});
    if (!place.photos || !place.photos.length) {
      photoStatus.textContent = "No Google photos are currently available.";
      return;
    }
    const figures = [];
    for (const photo of place.photos) {
      const figure = node("figure");
      const image = node("img");
      image.alt = "D Kandang Kudo Equestrian — Google Maps photo";
      image.loading = "lazy";
      image.src = photo.getURI({maxWidth:640});
      const caption = node("figcaption");
      for (const author of (photo.authorAttributions || [])) {
        const credit = attribution(author);
        if (!credit) continue;
        if (caption.childNodes.length) caption.append(", ");
        caption.append(credit);
      }
      if (!caption.childNodes.length) caption.textContent = "Google Maps";
      figure.append(image, caption);
      figures.push(figure);
    }
    gallery.replaceChildren(...figures);
    setupSlides();
    photoStatus.textContent = "Google Maps";
    photoStatus.classList.add("stable-attribution");
  }

  async function googleReviews() {
    const maps = await googleMaps();
    const {Place} = await maps.importLibrary("places");
    const place = new Place({id:placeId});
    await place.fetchFields({fields:["rating","userRatingCount","reviews"]});
    const elements = [];
    if (typeof place.rating === "number") {
      document.getElementById("stable-score").textContent = place.rating.toFixed(1) + " ★ · Google reviews";
      const score = node("p", "", "stable-rating");
      const text = place.rating.toFixed(1) + " / 5" +
        (typeof place.userRatingCount === "number" ? " (" + place.userRatingCount + " reviews)" : "");
      score.append(node("strong",text));
      elements.push(score);
    }
    for (const review of (place.reviews || [])) {
      const card = node("article","","stable-review");
      const author = attribution(review.authorAttribution);
      if (author) {
        author.className = "stable-review-author";
        card.append(author);
      }
      if (typeof review.rating === "number") card.append(node("p",review.rating + " / 5","stable-info-note"));
      if (review.relativePublishTimeDescription) card.append(node("p",review.relativePublishTimeDescription,"stable-info-note"));
      if (review.text) card.append(node("p",review.text));
      elements.push(card);
    }
    if (!elements.length) return;
    reviews.replaceChildren(...elements);
    reviewStatus.textContent = "Google Maps";
    reviewStatus.classList.add("stable-attribution");
  }

  const prev = details.querySelector(".stable-prev");
  const next = details.querySelector(".stable-next");
  const count = document.getElementById("stable-count");
  const position = () => Math.round(gallery.scrollLeft / Math.max(1, gallery.clientWidth));
  function updateCount() {
    count.textContent = (position()+1) + " / " + gallery.children.length;
  }
  function setupSlides() {
    prev.hidden = next.hidden = count.hidden = gallery.children.length < 2;
    gallery.scrollLeft = 0;
    updateCount();
  }
  function move(by) {
    const n = gallery.children.length;
    if (n < 2) return;
    const target = (position() + by + n) % n;
    gallery.scrollTo({left:target * gallery.clientWidth,
      behavior:matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"});
  }
  prev.addEventListener("click", () => move(-1));
  next.addEventListener("click", () => move(1));
  gallery.addEventListener("scroll", updateCount, {passive:true});
  const viewer = document.getElementById("stable-viewer");
  const fullPhoto = viewer.querySelector("img");
  for (const photo of gallery.querySelectorAll("img")) {
    photo.tabIndex = 0;
    photo.setAttribute("role", "button");
    photo.setAttribute("aria-label", "Enlarge photo: " + photo.alt);
    photo.addEventListener("click", () => {
      fullPhoto.src = photo.src;
      fullPhoto.alt = photo.alt;
      viewer.showModal();
    });
    photo.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        photo.click();
      }
    });
  }
  viewer.addEventListener("click", event => {
    if (event.target !== fullPhoto) viewer.close();
  });
  setupSlides();
  if (!key) return;

  function loadLive() {
    googlePhotos().catch(() => { photoStatus.textContent = "Live photos unavailable."; });
    googleReviews().catch(() => { reviewStatus.textContent = "Live reviews unavailable."; });
  }
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        observer.disconnect();
        loadLive();
      }
    });
    observer.observe(details);
  } else loadLive();
})();
