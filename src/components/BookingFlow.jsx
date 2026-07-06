import { useState, useEffect } from "react";
import Calendar from "react-calendar";

// API routes are served under the app's configured base path (e.g. "/book"
// in Webflow Cloud). Derive it from Astro's BASE_URL so fetches resolve
// correctly both locally and when deployed under a mount path. Trailing
// slash is stripped so we don't build "/book//api/...".
const BASE_PATH = (import.meta.env.BASE_URL || "").replace(/\/$/, "");

// Utility: get all dates between two dates (inclusive)
function getDatesInRange(start, end) {
  const dates = [];
  const current = new Date(start);
  current.setHours(0, 0, 0, 0);
  const endDate = new Date(end);
  endDate.setHours(0, 0, 0, 0);
  while (current <= endDate) {
    dates.push(new Date(current));
    current.setDate(current.getDate() + 1);
  }
  return dates;
}

function isSameDay(a, b) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

// A stay runs from 3pm on the check-in date to 11am on the checkout date.
const CHECK_IN_HOUR = 15;
const CHECK_OUT_HOUR = 11;

// A room holds up to this many guests.
const MAX_GUESTS = 4;

// Returns a copy of `date` with the time set to the given hour (local time).
function atHour(date, hour) {
  const d = new Date(date);
  d.setHours(hour, 0, 0, 0);
  return d;
}

// Number of nights = how many midnights the stay crosses. Since check-in is
// always in the afternoon and checkout in the morning, this is the difference
// in calendar days between the two dates.
function countNights(checkIn, checkOut) {
  const start = new Date(checkIn);
  start.setHours(0, 0, 0, 0);
  const end = new Date(checkOut);
  end.setHours(0, 0, 0, 0);
  return Math.round((end - start) / (1000 * 60 * 60 * 24));
}

// Shared field styles for the details form.
const INPUT_CLASS =
  "w-full rounded-xl border border-[#e0d8c6] bg-[#faf8f2] px-4 py-3 text-sm text-[#2e261c] placeholder:text-[#b3ab97] focus:outline-none focus:border-[#b08a4f] focus:ring-2 focus:ring-[#b08a4f]/25 transition-colors";
const LABEL_CLASS = "block text-sm font-medium text-[#4a4438] mb-1.5";
const PRIMARY_BTN =
  "rounded-xl py-4 px-6 text-sm font-medium tracking-wide transition-colors bg-[#2e261c] text-white hover:bg-[#413c30] disabled:bg-[#e2d9c5] disabled:text-[#a79e88] disabled:cursor-not-allowed";
const SECONDARY_BTN =
  "rounded-xl py-4 px-6 text-sm font-medium tracking-wide border border-[#d8cfba] text-[#4a4438] hover:bg-[#e7e0cf]/50 transition-colors";

export default function BookingFlow() {
  const [step, setStep] = useState(1);
  const [bookedDates, setBookedDates] = useState([]);
  const [loadingDates, setLoadingDates] = useState(true);
  const [dateRange, setDateRange] = useState([null, null]);
  const [form, setForm] = useState({
    name: "",
    email: "",
    phone: "",
    guests: 1,
    notes: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  // Tracks whether the next calendar click selects the checkout (end) date.
  // Toggles on each day click: first click = check-in, second = checkout.
  const [selectingEnd, setSelectingEnd] = useState(false);
  // The check-in date clicked first, used to bound the checkout selection so
  // the range can't be extended across an already-booked period.
  const [rangeStart, setRangeStart] = useState(null);

  // Fetch existing bookings on mount
  useEffect(() => {
    fetch(`${BASE_PATH}/api/bookings`)
      .then((r) => r.json())
      .then((data) => {
        const blocked = [];
        (data.bookings || []).forEach((b) => {
          if (b.status === "confirmed" && b.checkInDate && b.checkOutDate) {
            const range = getDatesInRange(
              new Date(b.checkInDate),
              new Date(b.checkOutDate)
            );
            blocked.push(...range);
          }
        });
        setBookedDates(blocked);
      })
      .catch(() => setBookedDates([]))
      .finally(() => setLoadingDates(false));
  }, []);

  const isDateBooked = (date) =>
    bookedDates.some((d) => isSameDay(d, date));

  // A stay must be at least one night, so a date is only a valid check-in if
  // the following day is available to select as the checkout. If the next day
  // is booked there's no valid checkout, so the date isn't selectable as a
  // check-in. It can still be a checkout, so this rule is skipped while the
  // user is selecting the end of the range (preserving checkout-only days).
  const isNextDayBooked = (date) => {
    const next = new Date(date);
    next.setDate(next.getDate() + 1);
    return isDateBooked(next);
  };

  // Nearest booked dates immediately before and after a given check-in. A
  // checkout can't reach past these without the range overlapping a booking.
  const overlapBounds = (start) => {
    let lower = null;
    let upper = null;
    for (const d of bookedDates) {
      if (d < start && (!lower || d > lower)) lower = d;
      if (d > start && (!upper || d < upper)) upper = d;
    }
    return { lower, upper };
  };

  const tileDisabled = ({ date, view }) => {
    if (view !== "month") return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (date < today) return true;
    if (isDateBooked(date)) return true;
    if (!selectingEnd) {
      // Selecting the check-in: require a free night immediately after.
      return isNextDayBooked(date);
    }
    // Selecting the checkout: don't let the range cross a booked block on
    // either side of the chosen check-in.
    if (rangeStart) {
      const { lower, upper } = overlapBounds(rangeStart);
      if (upper && date >= upper) return true;
      if (lower && date <= lower) return true;
    }
    return false;
  };

  // Toggle which endpoint the next click selects (check-in vs checkout) and
  // remember the check-in. Disabled tiles don't fire this, so the toggle
  // stays in sync with the selection.
  const handleClickDay = (value) => {
    if (!selectingEnd) {
      setRangeStart(value);
      setSelectingEnd(true);
    } else {
      setRangeStart(null);
      setSelectingEnd(false);
    }
  };

  const tileClassName = ({ date, view }) => {
    if (view !== "month") return null;
    if (isDateBooked(date)) return "booked-date";
    return null;
  };

  const handleCalendarChange = (value) => {
    setDateRange(value);
  };

  const [checkIn, checkOut] = dateRange;
  const nights = checkIn && checkOut ? countNights(checkIn, checkOut) : 0;

  // Guests must be a whole number between 1 and MAX_GUESTS.
  const guestsCount = parseInt(form.guests, 10);
  const guestsTooMany = guestsCount > MAX_GUESTS;
  const guestsValid = guestsCount >= 1 && guestsCount <= MAX_GUESTS;

  // Contextual hint shown on the right of the calendar legend.
  const selectionHint =
    checkIn && checkOut
      ? `${nights} night${nights !== 1 ? "s" : ""} selected`
      : selectingEnd
        ? "Select a checkout date"
        : "Select a check-in date";

  // The earliest selectable check-in: the first day from today that isn't
  // booked and has a free night after it. Used to default the calendar's
  // visible month so the user lands on real availability.
  const firstAvailableDate = (() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    for (let i = 0; i < 365; i++) {
      if (!isDateBooked(d) && !isNextDayBooked(d)) return new Date(d);
      d.setDate(d.getDate() + 1);
    }
    return new Date();
  })();

  const handleFormChange = (e) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  const handleConfirm = async () => {
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch(`${BASE_PATH}/api/create-booking`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name,
          email: form.email,
          phone: form.phone,
          checkInDate: atHour(checkIn, CHECK_IN_HOUR).toISOString(),
          checkOutDate: atHour(checkOut, CHECK_OUT_HOUR).toISOString(),
          guests: form.guests,
          notes: form.notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Booking failed");
      setStep(4);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const formatDate = (date) =>
    date
      ? date.toLocaleDateString("en-US", {
          weekday: "short",
          month: "long",
          day: "numeric",
          year: "numeric",
        })
      : "—";

  return (
    <div className="min-h-screen flex flex-col bg-[#f0ede5] text-[#2e261c]">
      {/* Navbar — mirrors https://freestay-hotel.webflow.io/ */}
      <nav className="bg-[#f0ede5] border-b border-[#e0dbd0]">
        <div className="max-w-[1080px] mx-auto px-5 sm:px-10 h-[60px] flex items-center justify-between">
          <a
            href="https://freestay-hotel.webflow.io/"
            className="flex items-center gap-2.5 no-underline"
          >
            <span className="w-[30px] h-[30px] rounded-full bg-[#b08a4f] flex items-center justify-center flex-shrink-0">
              <span className="font-logo text-base leading-none text-[#f0ede5]">
                F
              </span>
            </span>
            <span className="text-[15px] font-medium tracking-[-0.01em] text-[#2e261c]">
              FreeStay
            </span>
          </a>

          <ul className="hidden md:flex items-center gap-9 m-0 p-0 list-none">
            {["Rooms", "Spa & Onsen", "Dining", "Journal"].map((label) => (
              <li key={label}>
                <a
                  href="#"
                  className="text-sm font-normal text-[#2e261c] no-underline cursor-not-allowed"
                >
                  {label}
                </a>
              </li>
            ))}
          </ul>

          <div className="flex items-center gap-6">
            <a
              href="tel:+18085550142"
              className="hidden sm:inline text-[13px] text-[#5a4e3c] no-underline"
            >
              +1 808 555 0142
            </a>
            <a
              href="/book"
              className="bg-[#2e261c] text-[#f0ede5] text-[13px] font-medium tracking-[0.01em] px-5 py-2.5 no-underline"
            >
              Reserve
            </a>
          </div>
        </div>
      </nav>

      <main className="flex-1 w-full max-w-2xl mx-auto px-4 py-12">
        {/* Step indicator */}
        {step < 4 && (
          <div className="flex items-center justify-center mb-12">
            {["Dates", "Your Details", "Review"].map((label, i) => {
              const num = i + 1;
              const active = step === num;
              const done = step > num;
              return (
                <div key={num} className="flex items-center">
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium
                        ${done || active ? "bg-[#2e261c] text-white" : "bg-[#e4dcc9] text-[#b08a4f]"}`}
                    >
                      {done ? "✓" : num}
                    </div>
                    <span
                      className={`text-sm ${active ? "text-[#2e261c] font-medium" : "text-[#a79e88]"}`}
                    >
                      {label}
                    </span>
                  </div>
                  {i < 2 && (
                    <div className="w-8 sm:w-14 h-px bg-[#d8cfba] mx-3 sm:mx-4" />
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Step 1: Date selection */}
        {step === 1 && (
          <div>
            <p className="text-center text-xs tracking-[0.22em] uppercase text-[#b08a4f] font-semibold mb-3">
              Reservation
            </p>
            <h2 className="text-center font-display text-4xl sm:text-5xl text-[#2e261c] mb-3">
              Select your dates
            </h2>
            <p className="text-center text-[#6b6455] mb-8">
              Choose your check-in and check-out dates.
            </p>

            {loadingDates ? (
              <div className="text-center text-[#9a917c] text-sm py-12">
                Loading availability…
              </div>
            ) : (
              <>
                <style>{`
                  .react-calendar {
                    width: 100%;
                    border: none;
                    background: transparent;
                    font-family: inherit;
                  }
                  .react-calendar__navigation {
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    margin-bottom: 1.5rem;
                  }
                  .react-calendar__navigation__prev2-button,
                  .react-calendar__navigation__next2-button {
                    display: none;
                  }
                  .react-calendar__navigation__label {
                    flex-grow: 0 !important;
                    font-family: "Playfair Display", Georgia, serif;
                    font-size: 1.5rem;
                    font-weight: 500;
                    color: #2e261c;
                    background: none;
                    border: none;
                  }
                  .react-calendar__navigation button {
                    min-width: auto;
                    background: none;
                    border: none;
                    font-size: 1.5rem;
                    color: #9a917c;
                    cursor: pointer;
                    padding: 0 1rem;
                  }
                  .react-calendar__navigation button:enabled:hover {
                    color: #2e261c;
                  }
                  .react-calendar__navigation button:disabled {
                    color: #d8d0bd;
                    background: none;
                  }
                  .react-calendar__month-view__weekdays {
                    text-align: center;
                    font-size: 0.7rem;
                    letter-spacing: 0.08em;
                    text-transform: uppercase;
                    color: #b08a4f;
                    font-weight: 600;
                    padding-bottom: 0.75rem;
                  }
                  .react-calendar__month-view__weekdays abbr {
                    text-decoration: none;
                  }
                  .react-calendar__tile {
                    padding: 1rem 0.25rem;
                    border-radius: 0;
                    border: none;
                    background: none;
                    cursor: pointer;
                    font-size: 0.95rem;
                    color: #2e261c;
                  }
                  .react-calendar__tile:enabled:hover {
                    background: #f0ede5;
                  }
                  .react-calendar__tile:disabled {
                    color: #cfc7b4;
                    cursor: not-allowed;
                    background: none;
                  }
                  .react-calendar__tile--now {
                    font-weight: 700;
                  }
                  .react-calendar__tile--range {
                    background: #e8e0cd;
                    color: #2e261c;
                  }
                  .react-calendar__tile--active,
                  .react-calendar__tile--rangeStart,
                  .react-calendar__tile--rangeEnd {
                    background: #2e261c !important;
                    color: #ffffff !important;
                  }
                  .booked-date {
                    background: #f3dede !important;
                    color: #b07f7f !important;
                    cursor: not-allowed !important;
                  }
                `}</style>

                <div className="rounded-2xl border border-[#e7e0cf] bg-[#faf8f2] p-6 sm:p-8 shadow-sm">
                  <Calendar
                    onChange={handleCalendarChange}
                    onClickDay={handleClickDay}
                    value={dateRange}
                    selectRange={true}
                    tileDisabled={tileDisabled}
                    tileClassName={tileClassName}
                    minDate={new Date()}
                    defaultActiveStartDate={firstAvailableDate}
                  />
                </div>

                <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-[#6b6455]">
                  <span className="flex items-center gap-2">
                    <span className="w-4 h-4 rounded-sm bg-[#f3dede] border border-[#e6c9c9] inline-block" />
                    Booked
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="w-4 h-4 rounded-sm bg-[#2e261c] inline-block" />
                    Selected
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="w-4 h-4 rounded-sm bg-[#e8e0cd] inline-block" />
                    In range
                  </span>
                  <span className="ml-auto italic font-display text-[#9a917c]">
                    {selectionHint}
                  </span>
                </div>
              </>
            )}

            {checkIn && checkOut && (
              <div className="mt-6 rounded-xl border border-[#e7e0cf] bg-[#faf8f2] p-5">
                <div className="flex justify-between text-sm text-[#6b6455] mb-1">
                  <span>Check-in</span>
                  <span className="font-medium text-[#2e261c]">
                    {formatDate(checkIn)}
                  </span>
                </div>
                <div className="flex justify-between text-sm text-[#6b6455]">
                  <span>Check-out</span>
                  <span className="font-medium text-[#2e261c]">
                    {formatDate(checkOut)}
                  </span>
                </div>
                <div className="border-t border-[#eee7d7] mt-3 pt-3 flex justify-between text-sm">
                  <span className="text-[#6b6455]">Duration</span>
                  <span className="font-medium text-[#2e261c]">
                    {nights} night{nights !== 1 ? "s" : ""}
                  </span>
                </div>
              </div>
            )}

            <button
              onClick={() => setStep(2)}
              disabled={!checkIn || !checkOut || nights < 1}
              className={`mt-8 w-full ${PRIMARY_BTN}`}
            >
              Continue
            </button>
          </div>
        )}

        {/* Step 2: Guest details */}
        {step === 2 && (
          <div>
            <p className="text-center text-xs tracking-[0.22em] uppercase text-[#b08a4f] font-semibold mb-3">
              Your Details
            </p>
            <h2 className="text-center font-display text-4xl sm:text-5xl text-[#2e261c] mb-3">
              Tell us about you
            </h2>
            <p className="text-center text-[#6b6455] mb-8">
              We’ll use these details to confirm your reservation.
            </p>

            <div className="space-y-4">
              <div>
                <label className={LABEL_CLASS}>
                  Full name <span className="text-[#b08a4f]">*</span>
                </label>
                <input
                  type="text"
                  name="name"
                  value={form.name}
                  onChange={handleFormChange}
                  placeholder="Jane Smith"
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>
                  Email address <span className="text-[#b08a4f]">*</span>
                </label>
                <input
                  type="email"
                  name="email"
                  value={form.email}
                  onChange={handleFormChange}
                  placeholder="jane@example.com"
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Phone number</label>
                <input
                  type="tel"
                  name="phone"
                  value={form.phone}
                  onChange={handleFormChange}
                  placeholder="+1 (555) 000-0000"
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>
                  Number of guests <span className="text-[#b08a4f]">*</span>
                </label>
                <input
                  type="number"
                  name="guests"
                  min={1}
                  max={MAX_GUESTS}
                  value={form.guests}
                  onChange={handleFormChange}
                  className={`${INPUT_CLASS} ${
                    guestsTooMany
                      ? "border-[#c17a7a] focus:border-[#c17a7a] focus:ring-[#c17a7a]/25"
                      : ""
                  }`}
                />
                {guestsTooMany && (
                  <p className="mt-1.5 text-sm text-[#9b3d3d]">
                    This room holds up to {MAX_GUESTS} people.
                  </p>
                )}
              </div>
              <div>
                <label className={LABEL_CLASS}>Special requests or notes</label>
                <textarea
                  name="notes"
                  value={form.notes}
                  onChange={handleFormChange}
                  rows={3}
                  placeholder="Anything we should know?"
                  className={`${INPUT_CLASS} resize-none`}
                />
              </div>
            </div>

            <div className="flex gap-3 mt-8">
              <button onClick={() => setStep(1)} className={`flex-1 ${SECONDARY_BTN}`}>
                Back
              </button>
              <button
                onClick={() => setStep(3)}
                disabled={!form.name || !form.email || !guestsValid}
                className={`flex-1 ${PRIMARY_BTN}`}
              >
                Review booking
              </button>
            </div>
          </div>
        )}

        {/* Step 3: Review */}
        {step === 3 && (
          <div>
            <p className="text-center text-xs tracking-[0.22em] uppercase text-[#b08a4f] font-semibold mb-3">
              Review
            </p>
            <h2 className="text-center font-display text-4xl sm:text-5xl text-[#2e261c] mb-3">
              Review your booking
            </h2>
            <p className="text-center text-[#6b6455] mb-8">
              Please confirm everything looks correct.
            </p>

            <div className="rounded-xl border border-[#e7e0cf] bg-[#faf8f2] divide-y divide-[#eee7d7]">
              <div className="px-5 py-4">
                <p className="text-xs text-[#b08a4f] uppercase tracking-[0.15em] mb-3">
                  Stay details
                </p>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-[#6b6455]">Check-in</span>
                    <span className="font-medium text-[#2e261c]">
                      {formatDate(checkIn)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#6b6455]">Check-out</span>
                    <span className="font-medium text-[#2e261c]">
                      {formatDate(checkOut)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#6b6455]">Duration</span>
                    <span className="font-medium text-[#2e261c]">
                      {nights} night{nights !== 1 ? "s" : ""}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#6b6455]">Guests</span>
                    <span className="font-medium text-[#2e261c]">
                      {form.guests}
                    </span>
                  </div>
                </div>
              </div>
              <div className="px-5 py-4">
                <p className="text-xs text-[#b08a4f] uppercase tracking-[0.15em] mb-3">
                  Contact info
                </p>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-[#6b6455]">Name</span>
                    <span className="font-medium text-[#2e261c]">
                      {form.name}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#6b6455]">Email</span>
                    <span className="font-medium text-[#2e261c]">
                      {form.email}
                    </span>
                  </div>
                  {form.phone && (
                    <div className="flex justify-between">
                      <span className="text-[#6b6455]">Phone</span>
                      <span className="font-medium text-[#2e261c]">
                        {form.phone}
                      </span>
                    </div>
                  )}
                </div>
              </div>
              {form.notes && (
                <div className="px-5 py-4">
                  <p className="text-xs text-[#b08a4f] uppercase tracking-[0.15em] mb-2">
                    Special requests
                  </p>
                  <p className="text-sm text-[#4a4438]">{form.notes}</p>
                </div>
              )}
            </div>

            {error && (
              <p className="mt-4 text-sm text-[#9b3d3d] bg-[#f3dede] border border-[#e6c9c9] px-4 py-3 rounded-xl">
                {error}
              </p>
            )}

            <div className="flex gap-3 mt-8">
              <button onClick={() => setStep(2)} className={`flex-1 ${SECONDARY_BTN}`}>
                Back
              </button>
              <button
                onClick={handleConfirm}
                disabled={submitting}
                className={`flex-1 ${PRIMARY_BTN}`}
              >
                {submitting ? "Confirming…" : "Confirm booking"}
              </button>
            </div>
          </div>
        )}

        {/* Step 4: Success */}
        {step === 4 && (
          <div className="text-center py-8">
            <div className="w-16 h-16 bg-[#2e261c] rounded-full flex items-center justify-center mx-auto mb-6">
              <svg
                className="w-8 h-8 text-white"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M5 13l4 4L19 7"
                />
              </svg>
            </div>
            <p className="text-xs tracking-[0.22em] uppercase text-[#b08a4f] font-semibold mb-3">
              Confirmed
            </p>
            <h2 className="font-display text-4xl sm:text-5xl text-[#2e261c] mb-3">
              Booking confirmed!
            </h2>
            <p className="text-[#6b6455] mb-8">
              Thanks, {form.name}. Your stay at FreeStay Hotel has been booked.
            </p>

            <div className="rounded-xl border border-[#e7e0cf] bg-[#faf8f2] divide-y divide-[#eee7d7] text-left mb-8">
              <div className="px-5 py-4 space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-[#6b6455]">Check-in</span>
                  <span className="font-medium text-[#2e261c]">
                    {formatDate(checkIn)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6b6455]">Check-out</span>
                  <span className="font-medium text-[#2e261c]">
                    {formatDate(checkOut)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6b6455]">Guests</span>
                  <span className="font-medium text-[#2e261c]">
                    {form.guests}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6b6455]">Email</span>
                  <span className="font-medium text-[#2e261c]">
                    {form.email}
                  </span>
                </div>
              </div>
            </div>

            <button
              onClick={() => {
                setStep(1);
                setDateRange([null, null]);
                setSelectingEnd(false);
                setRangeStart(null);
                setForm({ name: "", email: "", phone: "", guests: 1, notes: "" });
                setError("");
              }}
              className={SECONDARY_BTN}
            >
              Make another booking
            </button>
          </div>
        )}
      </main>

      {/* Footer — mirrors https://freestay-hotel.webflow.io/ */}
      <footer className="bg-[#f0ede5] border-t border-[#e0dbd0] pt-15">
        <div className="max-w-[1080px] mx-auto px-5 sm:px-10">
          <div className="flex flex-wrap items-start gap-10 pb-12">
            <div className="w-full md:w-[30%] md:pr-10">
              <div className="flex items-center gap-2.5 mb-4">
                <span className="w-[30px] h-[30px] rounded-full bg-[#b08a4f] flex items-center justify-center flex-shrink-0">
                  <span className="font-logo text-base leading-none text-[#f0ede5]">
                    F
                  </span>
                </span>
                <span className="text-[15px] font-medium text-[#2e261c]">
                  FreeStay
                </span>
              </div>
              <p className="text-[13px] font-light leading-[1.65] text-[#7c6e56] m-0">
                An onsen wellness retreat in the Hakone hills. Naturally heated
                springs, cedar suites, and the art of doing nothing.
              </p>
            </div>

            {[
              {
                heading: "Stay",
                links: [
                  { label: "Suites & rooms", href: "#" },
                  { label: "Offers", href: "#" },
                  { label: "Gift vouchers", href: "#" },
                ],
              },
              {
                heading: "Explore",
                links: [
                  { label: "Spa & onsen", href: "#" },
                  { label: "Dining", href: "#" },
                  { label: "Journal", href: "#" },
                ],
              },
              {
                heading: "Contact",
                links: [
                  { label: "+1 808 555 0142", href: "tel:+18085550142" },
                  { label: "stay@freestay.com", href: "mailto:stay@freestay.com" },
                  { label: "Hakone, Kanagawa", href: "#" },
                ],
              },
            ].map((col) => (
              <div key={col.heading} className="w-[45%] md:w-[23%]">
                <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[#2e261c] mb-[18px]">
                  {col.heading}
                </p>
                <ul className="flex flex-col gap-3 m-0 p-0 list-none">
                  {col.links.map((link) => (
                    <li key={link.label}>
                      <a
                        href={link.href}
                        className="text-sm font-light text-[#5a4e3c] no-underline hover:text-[#2e261c] transition-colors"
                      >
                        {link.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>

          <div className="border-t border-[#e0dbd0] py-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <p className="text-xs text-[#7c6e56] m-0">
              © 2026 FreeStay Hotel. All rights reserved.
            </p>
            <ul className="flex items-center gap-5 m-0 p-0 list-none">
              {["Privacy", "Terms", "Accessibility"].map((label) => (
                <li key={label}>
                  <a
                    href="#"
                    className="text-xs text-[#7c6e56] no-underline hover:text-[#2e261c] transition-colors"
                  >
                    {label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </footer>
    </div>
  );
}
