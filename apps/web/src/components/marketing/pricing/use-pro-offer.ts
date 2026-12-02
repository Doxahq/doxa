import { useQuery } from "@tanstack/react-query"
import { DEFAULT_PRO_OFFER, FOUNDER_OFFER_KEY, FOUNDER_PRICE_NOTE, founderOfferLine, type OfferPrices } from "~/lib/marketing/pricing"
import { billingOffersQueryOptions, isBillingNotConfigured } from "~/lib/queries/billing"

/** The live Pro offer from `GET /billing/offers` (spec 7.5). Until it answers, or if it fails, the catalog prices. */
export function useProOffer() {
  const offersQuery = useQuery(billingOffersQueryOptions())
  const live = offersQuery.data?.find((offer) => offer.offerKey === FOUNDER_OFFER_KEY) ?? null
  const paymentsOpen = !(offersQuery.isError && isBillingNotConfigured(offersQuery.error))
  return { prices: (live ?? DEFAULT_PRO_OFFER) as OfferPrices, live, paymentsOpen }
}

/** "Only 12 founder spots left · price locked in forever" for the hero and the CTA bands. Null once the offer is full. */
export function useFounderNote(): string | null {
  const { live } = useProOffer()
  return live ? founderOfferLine(live) : FOUNDER_PRICE_NOTE
}
