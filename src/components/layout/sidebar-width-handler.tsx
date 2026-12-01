"use client";

import { useLayoutEffect } from 'react';
import { useSidebar } from '@/contexts/sidebar-context';
import { useIsMobile } from '@/hooks/useIsMobile';

export function SidebarWidthHandler({ children }: { children: React.ReactNode }) {
    const { isCollapsed } = useSidebar();
    const isMobile = useIsMobile();

    // useLayoutEffect (not useEffect): this component renders no JSX that depends on
    // isMobile, it only writes a CSS custom property straight to the DOM — useLayoutEffect runs
    // synchronously before the browser paints, so on a mobile hard-refresh the sidebar width
    // gets corrected to 0px before the first paint instead of flashing 256px for a frame first.
    useLayoutEffect(() => {
        document.documentElement.style.setProperty(
            '--sidebar-width',
            isMobile ? '0px' : (isCollapsed ? '80px' : '256px')
        );
    }, [isCollapsed, isMobile]);

    return <>{children}</>;
}
