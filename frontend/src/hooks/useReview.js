import { useCallback, useState } from "react";
import { startReviewJob, startYouTubeReviewJob, extractSelectedClip } from "../services/api";

export function useReview() {
  const [latestReview, setLatestReview] = useState(null);
  const startReview = useCallback(async (payload) => {
    const review = payload.videoFile
      ? await extractSelectedClip(payload)
      : payload.youtube_url
      ? await startYouTubeReviewJob(payload)
      : await startReviewJob(payload);
    setLatestReview(review);
    return review;
  }, []);
  return { latestReview, setLatestReview, startReview };
}
