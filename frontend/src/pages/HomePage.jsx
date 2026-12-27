import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { FlaskConical, Link2, ShieldCheck, Wallet } from "lucide-react";
import { startDemo } from "../api/demo";
import calendarImage from "../assets/P2.png";
import logo from "../assets/logo.png";
import { homePageStyles as s } from "../assets/dummyStyles";

const features = [
  {
    icon: Link2,
    title: "One link to share",
    text: "Customers open your link, pick a time and book. They do not need an account.",
  },
  {
    icon: ShieldCheck,
    title: "No double bookings",
    text: "If two people choose the same time at the same moment, only one of them gets it.",
  },
  {
    icon: Wallet,
    title: "Payments and refunds",
    text: "Take payment while booking. If you cancel a paid booking, the customer is refunded.",
  },
];

const steps = [
  { title: "Add your services", text: "Set a name, a length and a price for each one." },
  { title: "Set your hours", text: "Choose the days and times when you work." },
  { title: "Share your link", text: "Send it on WhatsApp or email and receive bookings." },
];

export default function HomePage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  const openDemo = async () => {
    setLoading(true);
    setMessage("");

    try {
      const { data } = await startDemo();
      localStorage.setItem("token", data.token);
      // "/" shows the dashboard once there is a token.
      navigate("/", { replace: true });
    } catch (error) {
      setMessage(error.response?.data?.message || "Could not start the demo");
      setLoading(false);
    }
  };

  return (
    <div className={s.page}>
      <header className={s.header}>
        <div className={s.logoRow}>
          <img src={logo} alt="" className={s.logoImg} />
          <span className={s.logoText}>BookOps</span>
        </div>
        <Link to="/login" className={s.loginLink}>Log in</Link>
      </header>

      <main>
        <section className={s.hero}>
          <div>
            <h1 className={s.heading}>
              Online booking for{" "}
              <span className={s.headingAccent}>small businesses</span>
            </h1>
            <p className={s.intro}>
              Salons, clinics, tutors and coaches get one page where customers
              choose a time, pay and receive a confirmation.
            </p>
            <div className={s.actions}>
              <button
                type="button"
                onClick={openDemo}
                disabled={loading}
                className={s.demoButton}
              >
                <FlaskConical className={s.buttonIcon} aria-hidden="true" />
                {loading ? "Opening the demo..." : "Try the demo"}
              </button>
              <Link to="/login" state={{ mode: "register" }} className={s.registerLink}>
                Create an account
              </Link>
            </div>
            <p className={s.demoNote}>
              The demo needs no sign-up. You get your own sample business for 2 hours.
            </p>
            {message && <p role="alert" className={s.error}>{message}</p>}
          </div>
          <img src={calendarImage} alt="" className={s.heroImage} />
        </section>

        <section className={s.band}>
          <div className={s.bandInner}>
            <h2 className={s.sectionTitle}>What it takes care of</h2>
            <div className={s.featureGrid}>
              {features.map((feature) => (
                <div key={feature.title}>
                  <feature.icon className={s.featureIcon} aria-hidden="true" />
                  <h3 className={s.featureTitle}>{feature.title}</h3>
                  <p className={s.featureText}>{feature.text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className={s.steps}>
          <h2 className={s.sectionTitle}>How to start</h2>
          <ol className={s.stepList}>
            {steps.map((step, index) => (
              <li key={step.title} className={s.step}>
                <p className={s.stepNumber}>Step {index + 1}</p>
                <h3 className={s.stepTitle}>{step.title}</h3>
                <p className={s.stepText}>{step.text}</p>
              </li>
            ))}
          </ol>
        </section>
      </main>

      <footer className={s.footer}>
        <Link to="/privacy" className={s.footerLink}>Privacy Policy</Link>
        <Link to="/terms" className={s.footerLink}>Terms of Service</Link>
      </footer>
    </div>
  );
}
