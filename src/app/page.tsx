"use client";

import { useState, useEffect, useRef } from "react";
import dynamic from "next/dynamic";
import { parseISO } from "date-fns";
import type { NoteRequest } from "@/components/notes/NotesPanel";
import { flashList } from "@/lib/flash";
import { useAgentUpdates } from "@/hooks/useAgentUpdates";
import { useCalendarDate } from "@/hooks/useCalendarDate";
import { formatDateKey } from "@/lib/utils";
import { TaskDestinations, OpenDailyNote } from "@/components/TaskDestinations";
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
  useReorderTabs,
  useCreateTab,
  useUpdateTab,
  useDeleteTab,
} from "@/hooks/useTabs";
import { useCalendarView } from "@/hooks/useCalendarView";
import { useViewport } from "@/hooks/useViewport";

const NotesPanel = dynamic(() => import("@/components/notes/NotesPanel"), { ssr: false });

export default function Home() {
  const viewport = useViewport();
  const { workspace, visibleDays, changeView } = useCalendarView(viewport);
  const { selectedDate, goToday, selectDate, navigate } = useCalendarDate();
  useAgentUpdates();
  const { data: tabs = [] } = useTabs();
  const [activeTabId, setActiveTabId] = useState("");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [notes, setNotes] = useState<NoteRequest | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [started, setStarted] = useState(false);
  const restore = useRef<HTMLElement | null>(null);
  function openNotes(request: NoteRequest) {
    if (!notes) restore.current = document.activeElement as HTMLElement | null;
    setStarted(true);
    setNotes(request);
  }
  function toggleNotes() {
    if (notes) closeNotes();
    else openNotes({date: formatDateKey(new Date())});
  }
  function closeNotes() {
    setNotes(null);
    setExpanded(false);
    requestAnimationFrame(() => {
      const target = restore.current;
      const opener = target?.isConnected && target !== document.body
        ? target : document.getElementById("toggle-notes");
      opener?.focus({ preventScroll: true });
    });
  }
  const reorderTabs = useReorderTabs();
  const createTab = useCreateTab();
  const updateTab = useUpdateTab();
  const deleteTab = useDeleteTab();
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const [sheetSnap, setSheetSnap] = useState<SnapPoint>("half");

  useEffect(() => {
    function handleSwipe(e: Event) {
      const { days } = (e as CustomEvent).detail;
      navigate(days);
    }
    window.addEventListener("calendar-swipe", handleSwipe);
    return () => window.removeEventListener("calendar-swipe", handleSwipe);
  }, [navigate]);

  // Remember the initially displayed category even before the first click.
  const resolvedActiveTabId = tabs.some(tab => tab.id === activeTabId) ? activeTabId : tabs[0]?.id ?? "";
  if (tabs.length && activeTabId !== resolvedActiveTabId) setActiveTabId(resolvedActiveTabId);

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
        onToggleNotes={toggleNotes}
        onOpenPalette={() => setPaletteOpen(true)}
        onToday={goToday}
      />
      <CommandPalette
        open={paletteOpen}
        onNotes={openNotes}
        onClose={() => setPaletteOpen(false)}
        tabs={tabs}
        onToday={goToday}
        onNavigateDay={selectDate}
        onShowTab={showTab}
      />
      <TopBar
        selectedDate={selectedDate}
        visibleDays={visibleDays}
        onViewChange={changeView}
        onNavigate={navigate}
        onToday={goToday}
        onDateSelect={selectDate}
        notesOpen={!!notes}
        onNotes={toggleNotes}
        onSearch={() => setPaletteOpen(true)}
      />

      {/* One layout tree, one drag context. viewport is null until the
          first client measurement, so nothing renders twice or guesses. */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <div ref={workspace} className="flex min-w-0 flex-1 flex-col @container"
          inert={!!notes && (expanded || viewport === "mobile")}>
      <OpenDailyNote.Provider value={date => openNotes({date})}>
      <TaskDestinations tabs={tabs}>
      <TodoDndProvider>
        {viewport === "mobile" ? (
          <>
            <div
              className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[#111] transition-[padding] duration-300 ease-out-expo motion-reduce:transition-none"
              data-mobile-calendar=""
              style={{ paddingBottom: sheetInset(sheetSnap) }}
            >
              <div className="min-h-0 min-w-0 flex-1">
                <CalendarView selectedDate={selectedDate} visibleDays={visibleDays} />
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
                  onReorderTabs={reorderTabs.mutate}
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
              <CalendarView selectedDate={selectedDate} visibleDays={visibleDays} />
            </div>

            <TabBar
              tabs={tabs}
              activeTabId={resolvedActiveTabId}
              onSelectTab={setActiveTabId}
              onReorderTabs={reorderTabs.mutate}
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
      </TaskDestinations>
      </OpenDailyNote.Provider>
        </div>
        {started && (
          <NotesPanel request={notes} tabs={tabs} expanded={expanded}
            expand={setExpanded} close={closeNotes}
            show={(source) => {
              if (viewport === "mobile") closeNotes();
              setExpanded(false);
              if (source.type === "day") selectDate(parseISO(source.date));
              else showTab(source.tabId, source.listId);
            }}
          />
        )}
      </div>
    </div>
  );
}
