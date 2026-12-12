import { useCallback, useEffect, useState } from 'react';
import {
  DraftAccountProposalStore,
  type DraftAccountProposal,
} from '../../services/draftProposals';

export function useDraftAccountProposals() {
  const [proposals, setProposals] = useState<DraftAccountProposal[]>([]);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    try {
      const items = await DraftAccountProposalStore.getProposals();
      setProposals(items);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
    return DraftAccountProposalStore.subscribe((items) => {
      setProposals(items);
      setLoading(false);
    });
  }, [reload]);

  return {
    proposals,
    count: proposals.length,
    loading,
    reload,
  };
}
