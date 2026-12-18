"use client";

import { Star, UsersRound } from "lucide-react";
import { displayDate, Empty, Panel } from "../../shared/ui.jsx";

// Member 3 (Module 3) - Reviews and ratings
// Show the same reviews and rating in the directory and profile.
export function CollectorFeedback({ collector, timeZone }) {
  const { rating, reviews } = collector;
  return <>
    {rating ? <div className="row rating"><Star size={17} aria-hidden="true" />
      {rating.average.toFixed(1)} out of 5 · {rating.count} {rating.count === 1 ? "review" : "reviews"}
    </div> : <p className="muted">No reviews yet</p>}
    {reviews.length > 0 && <details><summary>Recent customer reviews</summary>
      <ul className="data-list">{reviews.map((review) => <li key={review._id}>
        <strong>{review.name} · {review.rating} out of 5</strong>
        {review.createdAt && <p className="muted">{displayDate(review.createdAt, timeZone)}</p>}
        <p>{review.comment}</p>
      </li>)}</ul>
    </details>}
  </>;
}

export function Directory({ data }) {
  return <Panel title="Verified collectors">
    {data.collectors.length ? <div className="program-grid">{data.collectors.map((collector) => <article className="program-card stack" key={collector._id}>
      <div className="row"><div className="icon-tile"><UsersRound size={20} /></div><div>
        <h3>{collector.name}</h3><p className="muted">{collector.serviceArea} · {collector.vehicle}</p>
      </div></div>
      <CollectorFeedback collector={collector} timeZone={data.timeZone} />
    </article>)}</div> : <Empty>No collectors have been verified yet.</Empty>}
  </Panel>;
}
