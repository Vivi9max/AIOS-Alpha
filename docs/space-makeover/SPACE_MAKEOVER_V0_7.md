# AIOS Space Makeover v0\.7 — Order Economics & Closeout

## Scope

This module adds a separate order closeout record without changing the existing order schema or customer PDF delivery flow\.

It records:

- Actual direct cost in fen\.
- Production time in minutes\.
- Manually recorded customer acceptance\.
- Customer feedback\.
- Internal closeout notes\.
- Revision and timestamps\.

## Routes

- Founder page: `/founder/space-makeover/operations`
- Founder API: `/api/founder/space-makeover/closeout`

Both routes require the existing Founder authentication\.

## Persistence and safety

- Redis is required; no memory fallback\.
- Writes use compare\-and\-set revision retries\.
- Closeout records are keyed by an existing `sm-<uuid>` order ID\.
- API verifies the order exists before saving\.
- Request body is limited to 12 KB\.
- No payment provider, customer messaging, public publishing, or paid API is called\.

## Metric definition

`contributionFen = manuallyRecordedPaidAmountFen - actualCostFen`

This is an order contribution estimate before tax, platform fees, fixed overhead, and the value of founder labor\. It is not accounting net profit\.

## Manual acceptance test

1. Open the Founder order page and sign in as usual\.
2. Open `/founder/space-makeover/operations`\.
3. Select an existing order\.
4. Enter direct cost and production minutes; add feedback and notes\.
5. Save, refresh, and verify the values remain\.
6. Mark customer acceptance and save; verify the accepted count increments\.
7. Confirm an unknown order ID is rejected by the API\.
8. Confirm Redis unavailable returns 503 and does not write in memory\.
9. Confirm the PDF delivery route and customer token flow remain unchanged\.

## Limitations

- Payment values are inherited from the existing manually entered order record and are not verified by a payment provider\.
- Customer acceptance is a Founder\-entered event, not a cryptographic customer signature\.
- This module does not alter archived delivery versions or customer\-visible PDF snapshots\.
