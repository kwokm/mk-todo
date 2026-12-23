"use client";

import { useState } from "react";
import { Cheatsheet } from "./Cheatsheet";
import { Button } from "@/components/ui/button";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import type { CalendarViewSize, VisibleDays } from "@/hooks/useCalendarView";
import { cn } from "@/lib/utils";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Search,
  NotebookPen,
} from "lucide-react";

const iconButton = "text-white/50 hover:text-white size-11";

// The six folded arms from src/app/icon.svg, clockwise from the top.
const afterglow = ["#d087ff", "#ff739e", "#ff9966", "#ffcf64", "#ff8163", "#ff579d"];

function AfterglowAsterisk() {
  return (
    <svg
      aria-hidden="true"
      viewBox="17 17 94 94"
      width="11"
      height="11"
      className="ml-0.5 inline-block align-top drop-shadow-[0_0_4px_#ff764f80]"
    >
      {afterglow.map((color, index) => (
        <g key={color} transform={`rotate(${index * 60} 64 64)`}>
          <path d="M64 64L52 57L52 21Q52 17 56 17H72Q76 17 76 21V57Z" fill={color} />
          <path d="M64 64L52 57V21Q52 17 56 17H72Q76 17 76 21Z" fill="#ffffff20" />
          <path d="M64 64L76 21V57Z" fill="#44002821" />
        </g>
      ))}
    </svg>
  );
}

interface TopBarProps {
  selectedDate: Date;
  visibleDays: VisibleDays;
  onViewChange?: (days: CalendarViewSize) => void;
  onNavigate: (days: number) => void;
  onToday: () => void;
  onDateSelect: (date: Date) => void;
  onSearch: () => void;
  onNotes?: () => void;
  notesOpen?: boolean;
}

export function TopBar({
  selectedDate,
  visibleDays,
  onViewChange,
  onNavigate,
  onToday,
  onDateSelect,
  onSearch,
  onNotes,
  notesOpen,
}: TopBarProps) {
  const [calendarOpen, setCalendarOpen] = useState(false);
  return (
    // 1fr / auto / 1fr keeps the logomark on the true center line however
    // wide the flanking controls are.
    <header className="grid h-12 shrink-0 grid-cols-[1fr_auto] min-[460px]:grid-cols-[1fr_auto_1fr] items-center border-t border-[#9333ea] bg-[#111] px-[clamp(0px,20vw_-_64px,8px)] md:px-4">
      <div className="flex items-center md:gap-0.5 justify-self-start">
        <Button
          variant="ghost"
          size="sm"
          onClick={onToday}
          className="text-xs font-semibold tracking-wider text-white/70 hover:text-white h-11 pl-3 pr-0 transition-colors min-[340px]:pr-3"
        >
          TODAY
        </Button>
        <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="icon-xs"
              className={iconButton}
              aria-label="Pick a date"
            >
              <CalendarDays className="size-4" />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-auto p-0">
            <Calendar
              mode="single"
              selected={selectedDate}
              onSelect={(date) => {
                if (date) {
                  onDateSelect(date);
                  setCalendarOpen(false);
                }
              }}
              defaultMonth={selectedDate}
              classNames={{
                today: "bg-[#9333ea]/20 text-[#9333ea] rounded-md",
              }}
            />
          </PopoverContent>
        </Popover>
        <Cheatsheet />
        {onViewChange && (
          <div
            role="group"
            aria-label="Calendar view"
            className="ml-2 flex h-8 items-center rounded-md bg-white/5 px-0.5"
          >
            {([3, 5] as const).map(days => (
              <Button
                key={days}
                variant="ghost"
                size="sm"
                aria-pressed={visibleDays === days}
                onClick={() => onViewChange(days)}
                className="h-11 px-0 text-xs text-white/60 hover:bg-transparent hover:text-white focus-visible:ring-purple-400 dark:hover:bg-transparent"
              >
                <span className={cn(
                  "rounded-sm px-3 py-1.5",
                  visibleDays === days && "bg-purple-400/15 text-purple-200"
                )}>
                  {days} days
                </span>
              </Button>
            ))}
          </div>
        )}
      </div>

      <span className="hidden whitespace-nowrap text-sm font-bold uppercase tracking-wider min-[460px]:inline">
        <span className="text-[#9333ea]">MK-</span>
        <span className="text-white">TODO</span>
        <AfterglowAsterisk />
      </span>

      <div className="flex items-center gap-0.5 justify-self-end md:max-lg:-mr-2.5 max-lg:gap-0">
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={() => onNavigate(-7)}
          className={cn(iconButton, "hidden md:inline-flex")}
          aria-label="Previous week"
        >
          <ChevronsLeft className="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={() => onNavigate(-1)}
          className={iconButton}
          aria-label="Previous day"
        >
          <ChevronLeft className="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={() => onNavigate(1)}
          className={iconButton}
          aria-label="Next day"
        >
          <ChevronRight className="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={() => onNavigate(7)}
          className={cn(iconButton, "hidden md:inline-flex")}
          aria-label="Next week"
        >
          <ChevronsRight className="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={onSearch}
          className={iconButton}
          aria-label="Search"
          aria-keyshortcuts="Meta+K Control+K"
          aria-haspopup="dialog"
        >
          <Search className="size-4" />
        </Button>
        {onNotes && (
          <Button id="toggle-notes" variant="ghost" size="icon-xs" onClick={onNotes}
            aria-label="Notes" title="Notes" aria-pressed={notesOpen}
            className={cn(iconButton, notesOpen && "bg-purple-400/10 text-purple-300")}>
            <NotebookPen className="size-4" />
          </Button>
        )}
      </div>
    </header>
  );
}
