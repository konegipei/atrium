// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import { useEffect } from 'react';
import { ByokModal } from './components/ByokModal';
import { LeftConsole } from './components/LeftConsole';
import { PowerTimelinePanel } from './components/PowerTimelinePanel';
import { RightInspector } from './components/RightInspector';
import { SpatialStage } from './components/spatial/SpatialStage';
import { TopBar } from './components/TopBar';
import { useLivingStudioStore } from './store/useLivingStudioStore';

export function App() {
  const leftPaneOpen = useLivingStudioStore((s) => s.leftPaneOpen);
  const rightPaneOpen = useLivingStudioStore((s) => s.rightPaneOpen);
  const locale = useLivingStudioStore((s) => s.locale);
  const tickRealtime = useLivingStudioStore((s) => s.tickRealtime);

  // Sync <html lang> with active locale
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  // Smooth simulation tick loop (250ms real interval -> engine steps with slow-mo support)
  useEffect(() => {
    const id = window.setInterval(() => {
      tickRealtime(250);
    }, 250);
    return () => window.clearInterval(id);
  }, [tickRealtime]);

  return (
    <div className="h-dvh w-full flex flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      <TopBar />

      <div className="flex-1 min-h-0 w-full flex overflow-hidden">
        {leftPaneOpen && <LeftConsole />}

        <main className="flex-1 min-w-0 h-full flex flex-col overflow-hidden">
          <SpatialStage />
          <PowerTimelinePanel />
        </main>

        {rightPaneOpen && <RightInspector />}
      </div>

      <ByokModal />
    </div>
  );
}

export default App;
