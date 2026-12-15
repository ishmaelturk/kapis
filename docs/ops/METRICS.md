# Operations metrics

## Reservation cleanup

The `cleanupExpiredReservations` scheduled Function runs every 10 minutes in the
Europe/Istanbul timezone.

### `ops_metrics/cleanupExpiredReservations`

| Field | Meaning |
|---|---|
| `lastRunAt` | Server timestamp for the latest successful cleanup pass |
| `expiredReservations` | Reservation documents removed during the pass |
| `releasedListings` | Reserved listings returned to `available` during the pass |

The values describe one pass, not cumulative totals. A pass is successful only
when it writes the metrics document after processing the expired reservations.
