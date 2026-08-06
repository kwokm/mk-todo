"use client";

import { useState, useEffect, useRef } from "react";
import { addDays } from "@/lib/utils";
import { TopBar } from "@/components/TopBar";
import { CalendarView } from "@/components/CalendarView";
import { TabBar } from "@/components/TabBar";
import { ListView, ListScrollControls } from "@/components/ListView";
import { BottomSheet } from "@/components/BottomSheet";
import { TodoDndProvider } from "@/components/TodoDndProvider";
import { GlobalShortcuts } from "@/components/GlobalShortcuts";
import { CommandPalette } from "@/components/CommandPalette";
import {
  useTabs,
  useCreateTab,
  useUpdateTab,
  useDeleteTab,
} from "@/hooks/useTabs";

export default function Home() {
  const [currentStartDate, setCurrentStartDate] = useState(() => new Date());
  const { data: tabs = [] } = useTabs();
  const [activeTabId, setActiveTabId] = useState("");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const createTab = useCreateTab();
  const updateTab = useUpdateTab();
  const deleteTab = useDeleteTab();
  const listScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function handleSwipe(e: Event) {
      const { days } = (e as CustomEvent).detail;
      setCurrentStartDate((prev) => addDays(prev, days));
    }
    window.addEventListener("calendar-swipe", handleSwipe);
    return () => window.removeEventListener("calendar-swipe", handleSwipe);
  }, []);

  const resolvedActiveTabId = activeTabId || tabs[0]?.id || "";

  return (
    <div className="flex h-screen flex-col bg-black text-white">
      <GlobalShortcuts
        onOpenPalette={() => setPaletteOpen(true)}
        onToday={() => setCurrentStartDate(new Date())}
      />
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onNavigateDay={(date) => setCurrentStartDate(date)}
        onNavigateList={(tabId) => setActiveTabId(tabId)}
      />
      <TopBar
        currentStartDate={currentStartDate}
        onNavigate={(days) =>
          setCurrentStartDate((prev) => addDays(prev, days))
        }
        onToday={() => setCurrentStartDate(new Date())}
        onDateSelect={(date) => setCurrentStartDate(date)}
      />

        {/* Desktop layout — one drag context spanning days and lists */}
        <TodoDndProvider>
          <div className="hidden min-h-0 flex-1 flex-col md:flex">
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
                  scrollRef={listScrollRef}
                />
              )}
            </div>
          </div>
        </TodoDndProvider>

        {/* Mobile layout + bottom sheet share a second drag context
            (both trees stay mounted, so ids must not collide with desktop's) */}
        <TodoDndProvider>
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[#111] pb-20 md:hidden">
            <div className="min-h-0 min-w-0 flex-1">
              <CalendarView startDate={currentStartDate} />
            </div>
          </div>

          <BottomSheet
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
              <ListView activeTabId={resolvedActiveTabId} />
            )}
          </BottomSheet>
        </TodoDndProvider>
    </div>
  );
}
