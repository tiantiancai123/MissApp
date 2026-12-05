import type { Place } from './model';

export type PlaceReview = { poiId: string; verifiedAt: string; evidence: string; solo: 'verified' | 'group'; environment?: Place['environment']; reservation?: Place['reservation'] };
// 只有完成实地/可靠公开资料核验后才填写；北京目前没有已核验商家，不生成假“精选”。
const REVIEWS: PlaceReview[] = [];
export function applyPlaceReviews(places: Place[]): Place[] {
  return places.map(place => {
    const review = REVIEWS.find(r => r.poiId === place.id && r.evidence.trim() && /^\d{4}-\d{2}-\d{2}$/.test(r.verifiedAt));
    return review ? { ...place, solo: review.solo, verifiedAt: review.verifiedAt, environment: review.environment, reservation: review.reservation } : place;
  });
}
