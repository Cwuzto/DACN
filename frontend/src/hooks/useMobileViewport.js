import { useEffect, useState } from 'react';

const MOBILE_QUERY = '(max-width: 767px)';
const TABLET_OR_MOBILE_QUERY = '(max-width: 1023px)';

function getMatches(query) {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
        return false;
    }
    return window.matchMedia(query).matches;
}

/**
 * Theo dõi kích thước viewport qua matchMedia (không gây re-render liên tục khi resize).
 * @returns {{ isMobile: boolean, isCompact: boolean }}
 */
export default function useMobileViewport() {
    const [state, setState] = useState(() => ({
        isMobile: getMatches(MOBILE_QUERY),
        isCompact: getMatches(TABLET_OR_MOBILE_QUERY),
    }));

    useEffect(() => {
        if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
            return undefined;
        }

        const mobileMql = window.matchMedia(MOBILE_QUERY);
        const compactMql = window.matchMedia(TABLET_OR_MOBILE_QUERY);

        const update = () => {
            setState({
                isMobile: mobileMql.matches,
                isCompact: compactMql.matches,
            });
        };

        update();

        if (typeof mobileMql.addEventListener === 'function') {
            mobileMql.addEventListener('change', update);
            compactMql.addEventListener('change', update);
            return () => {
                mobileMql.removeEventListener('change', update);
                compactMql.removeEventListener('change', update);
            };
        }

        mobileMql.addListener(update);
        compactMql.addListener(update);
        return () => {
            mobileMql.removeListener(update);
            compactMql.removeListener(update);
        };
    }, []);

    return state;
}

