"use client";

import { useEffect, useState } from "react";
import { api, Field, isValidImageFile, readImage, Select } from "../../shared/ui.jsx";

// Member 4 (Module 1) - Choose an image from the campaign library
export function CampaignImage({ imageId, title }) {
  if (!imageId) return null;
  return <img className="campaign-image" src={`/api/campaign-images/${imageId}`} alt={title} loading="lazy" />;
}

export function CampaignImagePicker({ initialImageId, busy, setBusy }) {
  const [images, setImages] = useState([]);
  const [selected, setSelected] = useState(initialImageId || "");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function loadImages() {
      try {
        const result = await api("campaign-images");
        if (active) setImages(result);
      } catch (failure) {
        if (active) setError(failure.message);
      } finally {
        if (active) setBusy(false);
      }
    }
    loadImages();
    return () => { active = false; };
  }, [setBusy]);

  // Upload each photo separately so a large batch stays within request limits.
  async function upload(event) {
    const input = event.currentTarget;
    const files = Array.from(input.files);
    input.value = "";
    setBusy(true);
    setError("");
    const errors = [];
    for (const file of files) {
      try {
        if (!isValidImageFile(file)) {
          throw new Error("Choose a JPEG or PNG up to 2 MB.");
        }
        const image = await readImage(file);
        const name = file.name.slice(0, 120);
        const saved = await api("campaign-images", "POST", { name, image });
        // Add the saved image to the library and select it for the current campaign.
        setImages((current) => [saved, ...current]);
        setSelected(saved._id);
      } catch (failure) {
        errors.push(`${file.name}: ${failure.message}`);
      }
    }
    setError(errors.join("\n"));
    setBusy(false);
  }

  return <div className="upload-box full stack">
    <Field label="Upload campaign images" hint="JPEG or PNG, up to 2 MB each. Images can be reused for other campaigns.">
      <input type="file" accept="image/jpeg,image/png" multiple disabled={busy} onChange={upload} />
    </Field>
    {busy && <p role="status">Loading images...</p>}
    {error && <p role="alert" className="message error upload-error">{error}</p>}
    <Field label={`Image library (${images.length} images)`}>
      <Select name="imageId" value={selected} onChange={(event) => setSelected(event.target.value)}>
        <option value="">No image</option>
        {selected && !images.some(({ _id }) => _id === selected) && <option value={selected}>Current image</option>}
        {images.map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}
      </Select>
    </Field>
    <CampaignImage imageId={selected} title="Selected campaign image" />
  </div>;
}
