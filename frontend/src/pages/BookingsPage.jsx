import { useEffect, useState } from "react";
import p7Image from "../assets/P7.png";
import AppLayout from "../components/AppLayout";
import {
  listBookings,
  rescheduleBooking,
  updateBookingStatus,
} from "../api/bookings";
import {
  CalendarDays,
  Clock,
  XCircle,
  CreditCard,
  ExternalLink,
  Filter,
  Calendar,
  Info,
  RefreshCcw,
  Check,
} from "lucide-react";
import A1 from "../assets/avatars/A1.png";
import A2 from "../assets/avatars/A2.png";
import A3 from "../assets/avatars/A3.png";
import A4 from "../assets/avatars/A4.png";
import A5 from "../assets/avatars/A5.png";
import A6 from "../assets/avatars/A6.png";
import A7 from "../assets/avatars/A7.png";
import A8 from "../assets/avatars/A8.png";
import A9 from "../assets/avatars/A9.png";
import A10 from "../assets/avatars/A10.png";
import A11 from "../assets/avatars/A11.png";
import A12 from "../assets/avatars/A12.png";
import A13 from "../assets/avatars/A13.png";
import A15 from "../assets/avatars/A15.png";
import A16 from "../assets/avatars/A16.png";
import { bookingsPageStyles as s } from "../assets/dummyStyles";

const AVATAR_MAP = {
  "A1.png": A1,
  "A2.png": A2,
  "A3.png": A3,
  "A4.png": A4,
  "A5.png": A5,
  "A6.png": A6,
  "A7.png": A7,
  "A8.png": A8,
  "A9.png": A9,
  "A10.png": A10,
  "A11.png": A11,
  "A12.png": A12,
  "A13.png": A13,
  "A15.png": A15,
  "A16.png": A16,
};

const tabs = [
  { view: "upcoming", label: "Upcoming" },
  { view: "past", label: "Past" },
  { view: "cancelled", label: "Cancelled" },
];
const emptyList = { bookings: [], counts: {}, page: 1, pages: 1 };

export default function BookingsPage() {
  const [list, setList] = useState(null);
  const [filters, setFilters] = useState({
    view: "upcoming",
    page: 1,
    date: "",
    rescheduled: false,
  });
  const [refreshes, setRefreshes] = useState(0);
  const [message, setMessage] = useState("");
  const [reschedules, setReschedules] = useState({});
  const [cancelModalBookingId, setCancelModalBookingId] = useState(null);
  const [rescheduleModalBooking, setRescheduleModalBooking] = useState(null);

  const formatTimestamp = (value) => {
    if (!value) return "Not available";
    return new Intl.DateTimeFormat("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(value));
  };

  const loadBookings = () => setRefreshes((count) => count + 1);

  useEffect(() => {
    // Quick clicks can make answers arrive out of order. Only the latest counts.
    let isLatest = true;

    const fetchBookings = async () => {
      try {
        const { data } = await listBookings({
          view: filters.view,
          page: filters.page,
          date: filters.date || undefined,
          rescheduled: filters.rescheduled || undefined,
        });
        if (isLatest) setList(data);
      } catch (error) {
        if (!isLatest) return;
        setList((prev) => prev || emptyList);
        setMessage(error.response?.data?.message || "Could not load bookings");
      }
    };

    fetchBookings();
    return () => {
      isLatest = false;
    };
  }, [filters, refreshes]);

  // Any change of tab or filter starts again from the first page.
  const changeFilter = (change) =>
    setFilters((prev) => ({ ...prev, page: 1, ...change }));

  const changePage = (page) => {
    setFilters((prev) => ({ ...prev, page }));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const { bookings, counts, page, pages } = list || emptyList;

  const setStatus = async (booking, status) => {
    try {
      await updateBookingStatus(booking._id, status);
      setMessage("Booking cancelled. Customer notification was triggered.");
    } catch (error) {
      setMessage(error.response?.data?.message || "Could not update booking");
    }
    loadBookings();
  };

  const updateRescheduleDraft = (booking, key, value) => {
    setReschedules((prev) => ({
      ...prev,
      [booking._id]: {
        date: booking.date,
        startTime: booking.startTime,
        endTime: booking.endTime,
        ...prev[booking._id],
        [key]: value,
      },
    }));
  };

  const submitReschedule = async (booking) => {
    const draft = {
      date: booking.date,
      startTime: booking.startTime,
      endTime: booking.endTime,
      ...reschedules[booking._id],
    };

    try {
      const { data } = await rescheduleBooking(booking._id, draft);
      setMessage(
        data.email?.skipped
          ? `Booking rescheduled, but email was skipped: ${data.email.reason}`
          : "Booking rescheduled. Customer notification and calendar update were triggered.",
      );
      setReschedules((prev) => ({ ...prev, [booking._id]: undefined }));
      loadBookings();
    } catch (error) {
      setMessage(
        error.response?.data?.message || "Could not reschedule booking",
      );
    }
  };

  // Determine banner variant based on message content
  const getBannerVariant = (msg) =>
    msg.toLowerCase().includes("triggered") || msg.toLowerCase().includes("success")
      ? s.messageBannerSuccess
      : s.messageBannerInfo;

  return (
    <AppLayout>
      {/* Header */}
      <section className={s.headerSection}>
        <div className={s.headerLeftArea}>
          <div>
            <p className={s.bookingLabel}>Bookings</p>
            <h1 className={s.mainHeading}>
              Manage customer{" "}
              <span className={s.mainHeadingGradient}>appointments</span>
            </h1>
            <p className={s.subText}>
              Review payments, calendar sync, and appointment status from one calm workspace.
            </p>
          </div>
          <div className={s.illustrationContainer}>
            <img src={p7Image} alt="Illustration" className={s.illustrationImg} />
          </div>
        </div>

        <div className={s.filterRow}>
          <div className={s.filterDateContainer}>
            <CalendarDays className={s.filterIcon} />
            <input
              type="date"
              value={filters.date}
              onChange={(event) =>
                changeFilter({ date: event.target.value })
              }
              aria-label="Show one date only"
              className={s.filterDateInput}
              placeholder="Select date"
            />
          </div>
          <div className={s.filterStatusContainer}>
            <select
              value={filters.rescheduled ? "rescheduled" : ""}
              onChange={(event) =>
                changeFilter({ rescheduled: event.target.value === "rescheduled" })
              }
              aria-label="Show all or only rescheduled bookings"
              className={s.filterStatusSelect}
            >
              <option value="">All bookings</option>
              <option value="rescheduled">Rescheduled</option>
            </select>
            <Filter className={s.filterSelectIcon} />
          </div>
        </div>
      </section>

      {message && (
        <div
          className={`${s.messageBanner} ${getBannerVariant(message)}`}
        >
          <Info className="w-4 h-4" />
          {message}
        </div>
      )}

      <div className={s.tabRow}>
        {tabs.map(({ view, label }) => (
          <button
            key={view}
            type="button"
            aria-pressed={filters.view === view}
            onClick={() => changeFilter({ view })}
            className={`${s.tab} ${filters.view === view ? s.tabActive : s.tabInactive}`}
          >
            {label}
            <span className={s.tabCount}>{counts[view] ?? ""}</span>
          </button>
        ))}
      </div>

      {/* Booking cards */}
      <section className={s.bookingListSection}>
        {!list && <p className={s.loadingText}>Loading bookings...</p>}
        {list && bookings.length === 0 && (
          <div className={s.emptyStateContainer}>
            <CalendarDays className={s.emptyStateIcon} />
            <p className={s.emptyStateText}>
              {filters.date || filters.rescheduled
                ? `No ${filters.view} bookings match these filters.`
                : `No ${filters.view} bookings.`}
            </p>
          </div>
        )}

        {bookings.map((booking) => (
          <article key={booking._id} className={s.cardContainer}>
            <div className={s.cardInnerLayout}>
              {/* Left: booking info */}
              <div className={s.cardLeftBlock}>
                <div className={s.badgesContainer}>
                  <span
                    className={`${s.statusBadgeBase} ${s.statusBadgeClassMap[booking.status] || s.statusBadgeClassMap.default}`}
                  >
                    <Check className={s.badgeIcon} />
                    {booking.status.replace("_", " ")}
                  </span>
                  <span
                    className={`${s.paymentBadgeBase} ${s.paymentBadgeClassMap[booking.paymentStatus] || s.paymentBadgeClassMap.default}`}
                  >
                    <CreditCard className={s.badgeIcon} />
                    Payment:{" "}
                    {booking.paymentStatus?.replace("_", " ") || "Not Required"}
                  </span>
                  {booking.rescheduleCount > 0 && (
                    <span className={`${s.paymentBadgeBase} bg-orange-100 text-orange-700 ml-2`}>
                      <RefreshCcw className={s.badgeIcon} />
                      Rescheduled ({booking.rescheduleCount})
                    </span>
                  )}
                </div>

                <div className={s.customerInfoRow}>
                  <div className={s.customerAvatarContainer}>
                    <img
                      src={AVATAR_MAP[booking.customerAvatar || "A1.png"]}
                      alt={booking.customerName}
                      className={s.customerAvatarImg}
                    />
                  </div>
                  <div>
                    <h2 className={s.customerName}>{booking.customerName}</h2>
                    <p className={s.customerEmail}>{booking.customerEmail}</p>
                  </div>
                </div>

                <div className={s.bookingDetailsRow}>
                  <div className={s.bookingDetailsIconContainer}>
                    <CalendarDays className={s.bookingDetailsIcon} />
                  </div>
                  <div className={s.bookingDetailsTextContainer}>
                    <p className={s.bookingDateTimeText}>
                      {booking.date} • {booking.startTime} - {booking.endTime}
                    </p>
                    <div className={s.bookingServiceRow}>
                      <div className={s.bookingServiceDot}></div>
                      <p className={s.bookingServiceText}>
                        {booking.serviceId?.name || "Meeting"}
                        {booking.notes ? ` • ${booking.notes}` : ""}
                      </p>
                    </div>
                  </div>
                </div>

                <div className={s.timestampsContainer}>
                  <span className={s.timestampSpan}>
                    <Clock className={s.timestampIcon} />
                    Created: {formatTimestamp(booking.createdAt)}
                  </span>
                  <span className={s.timestampSpan}>
                    <RefreshCcw className={s.timestampIcon} />
                    Last updated: {formatTimestamp(booking.updatedAt)}
                  </span>
                </div>

                <div className={s.calendarSyncRow}>
                  <Calendar className={s.timestampIcon} />
                  Calendar:{" "}
                  {booking.googleEventId ? "Synced to Google" : "Not synced"}
                </div>

                {booking.customerCalendarUrl ? (
                  <a
                    href={booking.customerCalendarUrl}
                    target="_blank"
                    rel="noreferrer"
                    className={s.calendarLinkButton}
                  >
                    Customer calendar link
                    <ExternalLink className={s.calendarLinkIcon} />
                  </a>
                ) : (
                  <span className={s.calendarLinkUnavailable}>
                    Calendar link unavailable
                    <ExternalLink className={s.calendarLinkIcon} />
                  </span>
                )}
              </div>

              {/* Right: action buttons */}
              <div className={s.cardRightBlock}>
                <div className={s.actionButtonsContainer}>
                  {booking.status !== "cancelled" && booking.status !== "payment_failed" && (
                    <>
                      <button
                        type="button"
                        onClick={() => setRescheduleModalBooking(booking)}
                        className={s.rescheduleButton}
                      >
                        <CalendarDays className={s.actionIcon} />
                        Reschedule
                      </button>
                      <button
                        type="button"
                        onClick={() => setCancelModalBookingId(booking._id)}
                        className={s.cancelButton}
                      >
                        <XCircle className={s.actionIcon} />
                        Cancel
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          </article>
        ))}
      </section>

      {pages > 1 && (
        <nav className={s.pager} aria-label="Pages">
          <button
            type="button"
            disabled={page === 1}
            onClick={() => changePage(page - 1)}
            className={s.pagerButton}
          >
            Previous
          </button>
          <span className={s.pagerText}>
            Page {page} of {pages}
          </span>
          <button
            type="button"
            disabled={page === pages}
            onClick={() => changePage(page + 1)}
            className={s.pagerButton}
          >
            Next
          </button>
        </nav>
      )}

      {/* Modals */}
      {cancelModalBookingId && (
        <div className={s.modalOverlay}>
          <div className={s.modalContent}>
            <div className={s.modalHeader}>
              <h2 className={s.modalTitle}>Cancel Booking</h2>
              <button onClick={() => setCancelModalBookingId(null)} className={s.modalCloseBtn}>
                <XCircle className="w-5 h-5" />
              </button>
            </div>
            <div className={s.modalBody}>
              <p className={s.modalMessage}>Are you sure you want to cancel this booking? This action cannot be undone, and the customer will be notified. If they paid, they will be refunded in full.</p>
            </div>
            <div className={s.modalFooter}>
              <button 
                onClick={() => setCancelModalBookingId(null)} 
                className={s.modalButtonSecondary}
              >
                Keep Booking
              </button>
              <button 
                onClick={() => {
                  setStatus({ _id: cancelModalBookingId }, "cancelled");
                  setCancelModalBookingId(null);
                }} 
                className={s.modalButtonDanger}
              >
                Yes, Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {rescheduleModalBooking && (
        <div className={s.modalOverlay}>
          <div className={s.modalContent}>
            <div className={s.modalHeader}>
              <h2 className={s.modalTitle}>Reschedule Booking</h2>
              <button onClick={() => {
                setRescheduleModalBooking(null);
                setReschedules((prev) => ({ ...prev, [rescheduleModalBooking._id]: undefined }));
              }} className={s.modalCloseBtn}>
                <XCircle className="w-5 h-5" />
              </button>
            </div>
            <div className={s.modalBody}>
              <div className={s.rescheduleGrid}>
                <div className={s.rescheduleInputContainer}>
                  <CalendarDays className={s.rescheduleInputIcon} />
                  <input
                    type="date"
                    value={reschedules[rescheduleModalBooking._id]?.date ?? rescheduleModalBooking.date}
                    onChange={(event) =>
                      updateRescheduleDraft(rescheduleModalBooking, "date", event.target.value)
                    }
                    className={s.rescheduleInputField}
                  />
                </div>
                <div className={s.rescheduleInputContainer}>
                  <Clock className={s.rescheduleInputIcon} />
                  <input
                    type="time"
                    value={reschedules[rescheduleModalBooking._id]?.startTime ?? rescheduleModalBooking.startTime}
                    onChange={(event) =>
                      updateRescheduleDraft(rescheduleModalBooking, "startTime", event.target.value)
                    }
                    className={s.rescheduleInputField}
                  />
                </div>
                <div className={s.rescheduleInputContainer}>
                  <Clock className={s.rescheduleInputIcon} />
                  <input
                    type="time"
                    value={reschedules[rescheduleModalBooking._id]?.endTime ?? rescheduleModalBooking.endTime}
                    onChange={(event) =>
                      updateRescheduleDraft(rescheduleModalBooking, "endTime", event.target.value)
                    }
                    className={s.rescheduleInputField}
                  />
                </div>
              </div>
            </div>
            <div className={s.modalFooter}>
              <button 
                onClick={() => {
                  setRescheduleModalBooking(null);
                  setReschedules((prev) => ({ ...prev, [rescheduleModalBooking._id]: undefined }));
                }} 
                className={s.modalButtonSecondary}
              >
                Discard
              </button>
              <button 
                onClick={() => {
                  submitReschedule(rescheduleModalBooking);
                  setRescheduleModalBooking(null);
                }} 
                className={s.modalButtonPrimary}
              >
                Confirm Reschedule
              </button>
            </div>
          </div>
        </div>
      )}
    </AppLayout>
  );
}
