import { api } from '@/lib/api';
import { requirePlatformAdmin } from '../data';
import { Visits, type VisitsSummary } from '../visits';
import { Connectivity, type ConnectivitySummary } from '../connectivity';

export const dynamic = 'force-dynamic';

/** Visitas ao site: quantas pessoas chegam, de onde vêm e quantas criam conta; e falhas de ligação dos aparelhos. */
export default async function Visitas() {
  const [, visits, connectivity] = await Promise.all([
    requirePlatformAdmin(),
    api<VisitsSummary>('/v1/platform/visits?days=30'),
    api<ConnectivitySummary>('/v1/platform/connectivity?days=30'),
  ]);
  return (
    <>
      <h1>Visitas ao site</h1>
      <p className="sub">Os últimos 30 dias, sem cookies nem dados pessoais dos visitantes.</p>
      <Visits v={visits} />
      <Connectivity c={connectivity} />
    </>
  );
}
