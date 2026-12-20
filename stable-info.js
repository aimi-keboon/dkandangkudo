/* In-page stable information; no paid Google API request unless configured. */
(() => {
  const details = document.getElementById("stable-info");
  if (!details) return;
  const tabs = Array.from(details.querySelectorAll('[role="tab"]'));
  const map = document.getElementById("stable-map-frame");
  const key = details.dataset.googleApiKey.trim();
  const placeId = details.dataset.placeId;
  const summary = details.querySelector("summary");
  const gallery = document.getElementById("stable-photo-gallery");
  const photoStatus = document.getElementById("stable-photo-status");
  const reviews = document.getElementById("stable-review-list");
  const reviewStatus = document.getElementById("stable-review-status");
  let mapsPromise;
  const attempted = new Set();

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
    if (!elements.length) elements.push(node("p","No Google reviews are currently available."));
    reviews.replaceChildren(...elements);
    reviewStatus.textContent = "Google Maps";
    reviewStatus.classList.add("stable-attribution");
  }

  function loadPanel(tab) {
    if (tab.id === "stable-tab-location") {
      if (!map.src || map.src === "about:blank") map.src = map.dataset.src;
      return;
    }
    // No API key: show the website photo and clearly labelled public-review snapshot.
    if (!key || attempted.has(tab.id)) return;
    attempted.add(tab.id);
    const isPhotos = tab.id === "stable-tab-photos";
    const status = isPhotos ? photoStatus : reviewStatus;
    status.textContent = "Loading Google Maps information…";
    (isPhotos ? googlePhotos() : googleReviews()).catch(() => {
      status.textContent = "Live Google Maps content is temporarily unavailable. You can still open the Google listing below.";
    });
  }

  function activate(tab, focus) {
    for (const other of tabs) {
      const selected = other === tab;
      other.setAttribute("aria-selected", String(selected));
      other.tabIndex = selected ? 0 : -1;
      document.getElementById(other.getAttribute("aria-controls")).hidden = !selected;
    }
    if (focus) tab.focus();
    if (details.open) loadPanel(tab);
  }

  tabs.forEach((tab, i) => {
    tab.addEventListener("click", () => activate(tab, false));
    tab.addEventListener("keydown", event => {
      const next = {ArrowRight:(i+1)%tabs.length, ArrowLeft:(i+tabs.length-1)%tabs.length, Home:0, End:tabs.length-1}[event.key];
      if (next === undefined) return;
      event.preventDefault();
      activate(tabs[next], true);
    });
  });
  details.addEventListener("toggle", () => {
    if (details.open) loadPanel(tabs.find(tab => tab.getAttribute("aria-selected") === "true") || tabs[0]);
  });
  details.querySelector(".stable-close").addEventListener("click", () => {
    details.open = false;
    summary.focus({preventScroll:false});
  });
})();
