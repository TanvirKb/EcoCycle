"use client";

import { useRef, useState } from "react";
import { Camera, ScanLine } from "lucide-react";
import { api, Field, isValidImageFile, readImage } from "../../shared/ui.jsx";

// Member 4 (Module 2) - Gemini waste image scan
// Read the uploaded image and request a suggestion from Gemini.
export function usePickupPhoto() {
  const photoInput = useRef(null);
  const [image, setImage] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [reading, setReading] = useState(false);
  const [imageError, setImageError] = useState("");

  function clearPhoto() {
    setImage(null);
    setAnalysis(null);
    setImageError("");
  }

  async function changeImage(event) {
    const input = event.currentTarget;
    const file = input.files[0];
    clearPhoto();
    if (!file) return;
    if (!isValidImageFile(file)) {
      setImageError("Choose a nonempty JPEG or PNG up to 2 MB.");
      input.value = "";
      return;
    }
    setReading(true);
    try {
      setImage(await readImage(file));
    } catch (failure) {
      input.value = "";
      setImageError(failure.message);
    } finally {
      setReading(false);
    }
  }

  async function scan() {
    setScanning(true);
    setAnalysis(null);
    setImageError("");
    try {
      setAnalysis(await api("waste-suggestion", "POST", { image }));
    } catch (failure) {
      setImageError(`${failure.message} You can select a category manually.`);
    } finally {
      setScanning(false);
    }
  }

  function readyForReview() {
    if (!reading) return true;
    setImageError("Wait for your image to finish loading.");
    return false;
  }

  function removePhoto() {
    photoInput.current.value = "";
    clearPhoto();
  }

  return { photoInput, image, analysis, scanning, reading, imageError, changeImage, scan, removePhoto, readyForReview };
}

// Show the suggested category. The customer can use it or choose another.
export function PickupPhoto({ photo, categories, onSelectCategory }) {
  const { photoInput, image, analysis, scanning, reading, imageError, changeImage, scan, removePhoto } = photo;
  const suggestion = categories.find(({ _id }) => _id === analysis?.suggestion?._id);
  return <div className="upload-box full">
    <div className="row"><Camera size={20} /><strong>Waste photo (optional)</strong></div>
    <Field label="Upload JPEG or PNG, up to 2 MB"><input ref={photoInput} type="file" accept="image/jpeg,image/png" disabled={reading || scanning} onChange={changeImage} /></Field>
    {image && <div className="row">
      <button className="button small" type="button" disabled={scanning} onClick={scan}>
        <ScanLine size={17} /> {scanning ? "Analyzing…" : "Suggest waste category"}
      </button>
      <button className="button small" type="button" disabled={scanning} onClick={removePhoto}>Remove photo</button>
    </div>}
    {imageError && <p role="alert" className="message error">{imageError}</p>}
    {analysis && <div className="message">
      <div role="status">
        {suggestion && <strong>Suggested category · {suggestion.name}</strong>}
        <p>{analysis.explanation}</p>
        {analysis.percentages && <div className="stack">
          <small>Approximate share of visible waste</small>
          {analysis.percentages.filter(({ percentage }) => percentage > 0).map(({ name, percentage }) => <div className="row between" key={name}>
            <span>{name}</span><strong>{percentage}%</strong>
          </div>)}
        </div>}
        {!suggestion && <p>Choose the waste category manually.</p>}
      </div>
      {suggestion && <button type="button" className="button small" onClick={() => onSelectCategory(suggestion._id)}>Use suggestion</button>}
    </div>}
  </div>;
}
