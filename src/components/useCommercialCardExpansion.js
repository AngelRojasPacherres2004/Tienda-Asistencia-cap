import { useEffect, useState } from 'react';

export default function useCommercialCardExpansion() {
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (!expanded) return;
    const close = event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setExpanded(false);
      }
    };
    window.addEventListener('keydown', close, true);
    return () => window.removeEventListener('keydown', close, true);
  }, [expanded]);
  return { expanded, toggle: () => setExpanded(value => !value) };
}
