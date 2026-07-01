import { useState, useEffect } from "react";
import Calendar from "react-calendar";

const BASE_PATH = "";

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
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <header className="bg-white border-b border-gray-200 px-6 py-4">
        <h1 className="text-xl font-semibold text-gray-900">FreeStay Hotel</h1>
      </header>

      <main className="max-w-2xl mx-auto px-4 py-10">
        {/* Step indicator */}
        {step < 4 && (
          <div className="flex items-center gap-2 mb-8">
            {["Dates", "Your Details", "Review"].map((label, i) => {
              const num = i + 1;
              const active = step === num;
              const done = step > num;
              return (
                <div key={num} className="flex items-center gap-2">
                  <div
                    className={`w-7 h-7 rounded-full flex items-center justify-center text-sm font-medium
                      ${done ? "bg-gray-900 text-white" : active ? "bg-gray-900 text-white" : "bg-gray-200 text-gray-500"}`}
                  >
                    {done ? "✓" : num}
                  </div>
                  <span
                    className={`text-sm ${active ? "text-gray-900 font-medium" : "text-gray-400"}`}
                  >
                    {label}
                  </span>
                  {i < 2 && <span className="text-gray-300 mx-1">—</span>}
                </div>
              );
            })}
          </div>
        )}

        {/* Step 1: Date selection */}
        {step === 1 && (
          <div>
            <h2 className="text-2xl font-semibold text-gray-900 mb-1">
              Select your dates
            </h2>
            <p className="text-gray-500 mb-6">
              Choose your check-in and check-out dates.
            </p>

            {loadingDates ? (
              <div className="text-gray-400 text-sm">Loading availability…</div>
            ) : (
              <>
                <style>{`
                  .react-calendar {
                    width: 100%;
                    border: 1px solid #e5e7eb;
                    border-radius: 0.75rem;
                    padding: 1rem;
                    background: white;
                    font-family: inherit;
                  }
                  .react-calendar__navigation button {
                    font-size: 1rem;
                    font-weight: 500;
                    color: #111827;
                    background: none;
                    border: none;
                    padding: 0.5rem;
                    cursor: pointer;
                  }
                  .react-calendar__navigation button:disabled {
                    color: #d1d5db;
                  }
                  .react-calendar__month-view__weekdays {
                    text-align: center;
                    font-size: 0.75rem;
                    color: #6b7280;
                    font-weight: 500;
                    margin-bottom: 0.5rem;
                  }
                  .react-calendar__month-view__weekdays abbr {
                    text-decoration: none;
                  }
                  .react-calendar__tile {
                    padding: 0.6rem 0.25rem;
                    border-radius: 0;
                    border: none;
                    background: none;
                    cursor: pointer;
                    font-size: 0.875rem;
                    color: #111827;
                  }
                  .react-calendar__tile:disabled {
                    color: #d1d5db;
                    cursor: not-allowed;
                  }
                  .react-calendar__tile--now {
                    background: #f3f4f6;
                    font-weight: 600;
                  }
                  .react-calendar__tile--active,
                  .react-calendar__tile--rangeStart,
                  .react-calendar__tile--rangeEnd {
                    background: #111827 !important;
                    color: white !important;
                    border-radius: 0;
                  }
                  .react-calendar__tile--range {
                    background: #f3f4f6;
                    border-radius: 0;
                  }
                  .booked-date {
                    background: #e5e7eb !important;
                    color: #9ca3af !important;
                    text-decoration: line-through;
                    cursor: not-allowed !important;
                  }
                `}</style>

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

                <div className="mt-4 flex gap-4 text-sm">
                  <span className="flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-sm bg-gray-200 border border-gray-300 inline-block" />
                    Booked
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-sm bg-gray-900 inline-block" />
                    Selected
                  </span>
                </div>
              </>
            )}

            {checkIn && checkOut && (
              <div className="mt-6 p-4 bg-white border border-gray-200 rounded-xl">
                <div className="flex justify-between text-sm text-gray-600 mb-1">
                  <span>Check-in</span>
                  <span className="font-medium text-gray-900">
                    {formatDate(checkIn)}
                  </span>
                </div>
                <div className="flex justify-between text-sm text-gray-600">
                  <span>Check-out</span>
                  <span className="font-medium text-gray-900">
                    {formatDate(checkOut)}
                  </span>
                </div>
                <div className="border-t border-gray-100 mt-3 pt-3 flex justify-between text-sm">
                  <span className="text-gray-500">Duration</span>
                  <span className="font-medium text-gray-900">
                    {nights} night{nights !== 1 ? "s" : ""}
                  </span>
                </div>
              </div>
            )}

            <button
              onClick={() => setStep(2)}
              disabled={!checkIn || !checkOut || nights < 1}
              className="mt-6 w-full bg-gray-900 text-white py-3 px-6 rounded-xl font-medium
                disabled:opacity-40 disabled:cursor-not-allowed hover:bg-gray-700 transition-colors"
            >
              Continue
            </button>
          </div>
        )}

        {/* Step 2: Guest details */}
        {step === 2 && (
          <div>
            <h2 className="text-2xl font-semibold text-gray-900 mb-1">
              Your details
            </h2>
            <p className="text-gray-500 mb-6">
              Tell us a bit about yourself.
            </p>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Full name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  name="name"
                  value={form.name}
                  onChange={handleFormChange}
                  placeholder="Jane Smith"
                  className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-gray-900"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Email address <span className="text-red-500">*</span>
                </label>
                <input
                  type="email"
                  name="email"
                  value={form.email}
                  onChange={handleFormChange}
                  placeholder="jane@example.com"
                  className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-gray-900"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Phone number
                </label>
                <input
                  type="tel"
                  name="phone"
                  value={form.phone}
                  onChange={handleFormChange}
                  placeholder="+1 (555) 000-0000"
                  className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-gray-900"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Number of guests <span className="text-red-500">*</span>
                </label>
                <input
                  type="number"
                  name="guests"
                  min={1}
                  value={form.guests}
                  onChange={handleFormChange}
                  className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-gray-900"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Special requests or notes
                </label>
                <textarea
                  name="notes"
                  value={form.notes}
                  onChange={handleFormChange}
                  rows={3}
                  placeholder="Anything we should know?"
                  className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-gray-900 resize-none"
                />
              </div>
            </div>

            <div className="flex gap-3 mt-6">
              <button
                onClick={() => setStep(1)}
                className="flex-1 border border-gray-200 text-gray-700 py-3 px-6 rounded-xl font-medium hover:bg-gray-50 transition-colors"
              >
                Back
              </button>
              <button
                onClick={() => setStep(3)}
                disabled={!form.name || !form.email || !form.guests}
                className="flex-1 bg-gray-900 text-white py-3 px-6 rounded-xl font-medium
                  disabled:opacity-40 disabled:cursor-not-allowed hover:bg-gray-700 transition-colors"
              >
                Review booking
              </button>
            </div>
          </div>
        )}

        {/* Step 3: Review */}
        {step === 3 && (
          <div>
            <h2 className="text-2xl font-semibold text-gray-900 mb-1">
              Review your booking
            </h2>
            <p className="text-gray-500 mb-6">
              Please confirm everything looks correct.
            </p>

            <div className="bg-white border border-gray-200 rounded-xl divide-y divide-gray-100">
              <div className="px-5 py-4">
                <p className="text-xs text-gray-400 uppercase tracking-wide mb-3">
                  Stay details
                </p>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-gray-500">Check-in</span>
                    <span className="font-medium text-gray-900">
                      {formatDate(checkIn)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-500">Check-out</span>
                    <span className="font-medium text-gray-900">
                      {formatDate(checkOut)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-500">Duration</span>
                    <span className="font-medium text-gray-900">
                      {nights} night{nights !== 1 ? "s" : ""}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-500">Guests</span>
                    <span className="font-medium text-gray-900">
                      {form.guests}
                    </span>
                  </div>
                </div>
              </div>
              <div className="px-5 py-4">
                <p className="text-xs text-gray-400 uppercase tracking-wide mb-3">
                  Contact info
                </p>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-gray-500">Name</span>
                    <span className="font-medium text-gray-900">
                      {form.name}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-500">Email</span>
                    <span className="font-medium text-gray-900">
                      {form.email}
                    </span>
                  </div>
                  {form.phone && (
                    <div className="flex justify-between">
                      <span className="text-gray-500">Phone</span>
                      <span className="font-medium text-gray-900">
                        {form.phone}
                      </span>
                    </div>
                  )}
                </div>
              </div>
              {form.notes && (
                <div className="px-5 py-4">
                  <p className="text-xs text-gray-400 uppercase tracking-wide mb-2">
                    Special requests
                  </p>
                  <p className="text-sm text-gray-700">{form.notes}</p>
                </div>
              )}
            </div>

            {error && (
              <p className="mt-4 text-sm text-red-600 bg-red-50 px-4 py-3 rounded-xl">
                {error}
              </p>
            )}

            <div className="flex gap-3 mt-6">
              <button
                onClick={() => setStep(2)}
                className="flex-1 border border-gray-200 text-gray-700 py-3 px-6 rounded-xl font-medium hover:bg-gray-50 transition-colors"
              >
                Back
              </button>
              <button
                onClick={handleConfirm}
                disabled={submitting}
                className="flex-1 bg-gray-900 text-white py-3 px-6 rounded-xl font-medium
                  disabled:opacity-40 disabled:cursor-not-allowed hover:bg-gray-700 transition-colors"
              >
                {submitting ? "Confirming…" : "Confirm booking"}
              </button>
            </div>
          </div>
        )}

        {/* Step 4: Success */}
        {step === 4 && (
          <div className="text-center py-8">
            <div className="w-16 h-16 bg-gray-900 rounded-full flex items-center justify-center mx-auto mb-6">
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
            <h2 className="text-2xl font-semibold text-gray-900 mb-2">
              Booking confirmed!
            </h2>
            <p className="text-gray-500 mb-8">
              Thanks, {form.name}. Your stay at FreeStay Hotel has been booked.
            </p>

            <div className="bg-white border border-gray-200 rounded-xl divide-y divide-gray-100 text-left mb-8">
              <div className="px-5 py-4 space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-gray-500">Check-in</span>
                  <span className="font-medium text-gray-900">
                    {formatDate(checkIn)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Check-out</span>
                  <span className="font-medium text-gray-900">
                    {formatDate(checkOut)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Guests</span>
                  <span className="font-medium text-gray-900">
                    {form.guests}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Email</span>
                  <span className="font-medium text-gray-900">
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
              className="border border-gray-200 text-gray-700 py-3 px-6 rounded-xl font-medium hover:bg-gray-50 transition-colors"
            >
              Make another booking
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
