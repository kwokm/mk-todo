"use client";

import { useState, useEffect, useRef } from "react";
import { flashList } from "@/lib/flash";
import { addDays } from "@/lib/utils";
import { TopBar } from "@/components/TopBar";
import { CalendarView } from "@/components/CalendarView";
import { TabBar } from "@/components/TabBar";
import { ListView, ListScrollControls } from "@/components/ListView";
import { BottomSheet, sheetInset, type SnapPoint } from "@/components/BottomSheet";
import { TodoDndProvider } from "@/components/TodoDndProvider";
import { GlobalShortcuts } from "@/components/GlobalShortcuts";
import { CommandPalette } from "@/components/CommandPalette";
import {
  useTabs,
  useCreateTab,
  useUpdateTab,
  useDeleteTab,
} from "@/hooks/useTabs";
import { useViewport } from "@/hooks/useViewport";

export default function Home() {
  const viewport = useViewport();
  const [currentStartDate, setCurrentStartDate] = useState(() => new Date());
  const { data: tabs = [] } = useTabs();
  const [activeTabId, setActiveTabId] = useState("");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const createTab = useCreateTab();
  const updateTab = useUpdateTab();
  const deleteTab = useDeleteTab();
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const [sheetSnap, setSheetSnap] = useState<SnapPoint>("half");

  useEffect(() => {
    function handleSwipe(e: Event) {
      const { days } = (e as CustomEvent).detail;
      setCurrentStartDate((prev) => addDays(prev, days));
    }
    window.addEventListener("calendar-swipe", handleSwipe);
    return () => window.removeEventListener("calendar-swipe", handleSwipe);
  }, []);

  const resolvedActiveTabId = activeTabId || tabs[0]?.id || "";

  // Bring a tab's lists into view; on mobile they live in the sheet,
  // which may be collapsed.
  function showTab(tabId: string, listId?: string) {
    setActiveTabId(tabId);
    if (listId) flashList(tabId, listId);
    setSheetSnap((snap) => (snap === "collapsed" ? "half" : snap));
  }

  return (
    <div className="flex h-dvh flex-col bg-black text-white">
      <GlobalShortcuts
        onOpenPalette={() => setPaletteOpen(true)}
        onToday={() => setCurrentStartDate(new Date())}
      />
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        tabs={tabs}
        onToday={() => setCurrentStartDate(new Date())}
        onNavigateDay={(date) => setCurrentStartDate(date)}
        onShowTab={showTab}
      />
      <TopBar
        currentStartDate={currentStartDate}
        onNavigate={(days) =>
          setCurrentStartDate((prev) => addDays(prev, days))
        }
        onToday={() => setCurrentStartDate(new Date())}
        onDateSelect={(date) => setCurrentStartDate(date)}
        onSearch={() => setPaletteOpen(true)}
      />

      {/* One layout tree, one drag context. viewport is null until the
          first client measurement, so nothing renders twice or guesses. */}
      <TodoDndProvider>
        {viewport === "mobile" ? (
          <>
            <div
              className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[#111] transition-[padding] duration-300 ease-out-expo motion-reduce:transition-none"
              style={{ paddingBottom: sheetInset(sheetSnap) }}
            >
              <div className="min-h-0 min-w-0 flex-1">
                <CalendarView startDate={currentStartDate} />
              </div>
            </div>

            <BottomSheet
              snap={sheetSnap}
              onSnapChange={setSheetSnap}
              header={
                <TabBar
                  tabs={tabs}
                  activeTabId={resolvedActiveTabId}
                  onSelectTab={setActiveTabId}
                  onCreateTab={() => createTab.mutate({ name: "New Tab" })}
                  onUpdateTab={(tabId, name) => updateTab.mutate({ tabId, name })}
                  onDeleteTab={(tabId) => deleteTab.mutate({ tabId })}
                />
              }
            >
              {resolvedActiveTabId && (
                <ListView activeTabId={resolvedActiveTabId} variant="stacked" />
              )}
            </BottomSheet>
          </>
        ) : viewport ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-[11] bg-[#111]">
              <CalendarView startDate={currentStartDate} />
            </div>

            <TabBar
              tabs={tabs}
              activeTabId={resolvedActiveTabId}
              onSelectTab={setActiveTabId}
              onCreateTab={() => createTab.mutate({ name: "New Tab" })}
              onUpdateTab={(tabId, name) => updateTab.mutate({ tabId, name })}
              onDeleteTab={(tabId) => deleteTab.mutate({ tabId })}
              actions={<ListScrollControls targetRef={listScrollRef} />}
            />

            <div className="min-h-0 flex-[9] bg-[#0a0a0a]">
              {resolvedActiveTabId && (
                <ListView
                  activeTabId={resolvedActiveTabId}
                  variant="columns"
                  scrollRef={listScrollRef}
                />
              )}
            </div>
          </div>
        ) : null}
      </TodoDndProvider>
    </div>
  );
}
