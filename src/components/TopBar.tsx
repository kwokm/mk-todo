"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { CalendarDays, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";

interface TopBarProps {
  currentStartDate: Date;
  onNavigate: (days: number) => void;
  onToday: () => void;
  onDateSelect: (date: Date) => void;
}

export function TopBar({ currentStartDate, onNavigate, onToday, onDateSelect }: TopBarProps) {
  const [calendarOpen, setCalendarOpen] = useState(false);
  return (
    // 1fr / auto / 1fr keeps the logomark on the true center line however
    // wide the flanking controls are.
    <header className="grid h-12 shrink-0 grid-cols-[1fr_auto_1fr] items-center border-t border-[#9333ea] bg-[#111] px-4">
      <Button
        variant="ghost"
        size="sm"
        onClick={onToday}
        className="justify-self-start text-xs font-semibold tracking-wider text-white/70 hover:text-white"
      >
        TODAY
      </Button>

      <span className="text-sm font-bold uppercase tracking-wider">
        <span className="text-[#9333ea]">MK-</span>
        <span className="text-white">TODO</span>
        <span className="text-red-500">*</span>
      </span>

      <div className="flex items-center gap-0.5 justify-self-end">
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={() => onNavigate(-7)}
          className="hidden text-white/50 hover:text-white md:inline-flex"
          aria-label="Previous week"
        >
          <ChevronsLeft className="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={() => onNavigate(-1)}
          className="text-white/50 hover:text-white"
          aria-label="Previous day"
        >
          <ChevronLeft className="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={() => onNavigate(1)}
          className="text-white/50 hover:text-white"
          aria-label="Next day"
        >
          <ChevronRight className="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={() => onNavigate(7)}
          className="hidden text-white/50 hover:text-white md:inline-flex"
          aria-label="Next week"
        >
          <ChevronsRight className="size-4" />
        </Button>
        <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="icon-xs"
              className="ml-1 text-white/50 hover:text-white"
              aria-label="Pick a date"
            >
              <CalendarDays className="size-4" />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-auto p-0">
            <Calendar
              mode="single"
              selected={currentStartDate}
              onSelect={(date) => {
                if (date) {
                  onDateSelect(date);
                  setCalendarOpen(false);
                }
              }}
              defaultMonth={currentStartDate}
              classNames={{
                today: "bg-[#9333ea]/20 text-[#9333ea] rounded-md",
              }}
            />
          </PopoverContent>
        </Popover>
      </div>
    </header>
  );
}
