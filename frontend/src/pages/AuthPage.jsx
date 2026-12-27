import { useState, useEffect } from "react";
import { useLocation, useNavigate, Link } from "react-router-dom";
import {
  login,
  register,
  requestPasswordReset,
  requestRegistrationOtp,
  resetPassword,
  verifyRegistrationOtp,
} from "../api/auth";
import { startDemo } from "../api/demo";
import logo from '../assets/logo.png';
import {
  User,
  Mail,
  Lock,
  Building2,
  ArrowRight,
  CalendarDays,
  Shield,
  Zap,
  BadgeCheck,
  FlaskConical,
} from "lucide-react";
import { authPageStyles as s, demoStyles } from "../assets/dummyStyles";

const initialForm = {
  name: "",
  email: "",
  password: "",
  businessName: "",
  emailOtp: "",
};

export default function AuthPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [mode, setMode] = useState(location.state?.mode === "register" ? "register" : "login");
  const [form, setForm] = useState(initialForm);
  const [loading, setLoading] = useState(false);
  const [otpLoading, setOtpLoading] = useState(false);
  const [otpSentTo, setOtpSentTo] = useState("");
  const [otpVerified, setOtpVerified] = useState(false);
  const [message, setMessage] = useState("");
  const [otpCooldown, setOtpCooldown] = useState(0);

  const isRegister = mode === "register";
  const isReset = mode === "reset";
  const fromLocation = location.state?.from;
  const redirectTo = fromLocation
    ? `${fromLocation.pathname}${fromLocation.search || ""}`
    : "/profile";

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const interval = setInterval(() => {
      setOtpCooldown((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [otpCooldown]);

  const handleChange = async (event) => {
    const { name, value } = event.target;

    if (name === "emailOtp") {
      const digitsOnly = value.replace(/\D/g, "").slice(0, 6);
      setForm((prev) => ({ ...prev, emailOtp: digitsOnly }));
      if (otpVerified) setOtpVerified(false);

      if (isRegister && digitsOnly.length === 6 && form.email) {
        try {
          await verifyRegistrationOtp({
            email: form.email,
            emailOtp: digitsOnly,
          });
          setOtpVerified(true);
          setMessage("Email verified successfully.");
        } catch (error) {
          setOtpVerified(false);
          setMessage(error.response?.data?.message || "Invalid OTP");
        }
      }
      return;
    }

    if (name === "email") {
      setOtpVerified(false);
      setOtpSentTo("");
      setForm((prev) => ({
        ...prev,
        email: value,
        emailOtp: "",
      }));
      return;
    }

    setForm((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const sendOtp = async () => {
    if (!form.email) {
      setMessage("Enter your email first");
      return;
    }

    setOtpLoading(true);
    setMessage("");

    try {
      const { data } = await (isReset
        ? requestPasswordReset(form.email)
        : requestRegistrationOtp(form.email));
      setOtpSentTo(form.email.trim().toLowerCase());
      setOtpVerified(false);
      setOtpCooldown(30);
      setMessage(isReset ? data.message : "Verification code sent to your email");
    } catch (error) {
      setMessage(error.response?.data?.message || "Could not send code");
    } finally {
      setOtpLoading(false);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setLoading(true);
    setMessage("");

    try {
      const { email, password, emailOtp } = form;
      const submit = {
        login: () => login({ email, password }),
        register: () => register(form),
        reset: () => resetPassword({ email, password, emailOtp }),
      }[mode];
      const { data } = await submit();

      if (data.token) {
        localStorage.setItem("token", data.token);
      }
      navigate(redirectTo, { replace: true });
    } catch (error) {
      setMessage(error.response?.data?.message || "Authentication failed");
    } finally {
      setLoading(false);
    }
  };

  const openDemo = async () => {
    setLoading(true);
    setMessage("");

    try {
      const { data } = await startDemo();
      localStorage.setItem("token", data.token);
      navigate("/", { replace: true });
    } catch (error) {
      setMessage(error.response?.data?.message || "Could not start the demo");
      setLoading(false);
    }
  };

  const changeMode = (nextMode) => {
    setMode(nextMode);
    setMessage("");
    setOtpSentTo("");
    setOtpVerified(false);
    setOtpCooldown(0);
    setForm((prev) => ({ ...prev, password: "", emailOtp: "" }));
  };

  const text = {
    login: { title: "Welcome back", subtitle: "Log in to manage your bookings", button: "Log in" },
    register: { title: "Create account", subtitle: "Set up your business in minutes", button: "Create account" },
    reset: { title: "Reset password", subtitle: "We will email you a code to confirm it is you", button: "Change password" },
  }[mode];

  return (
    <div className={s.pageBg}>
      <div className={s.gridContainer}>
        {/* Left: branding */}
        <section className={s.brandSection}>
          <Link to="/" className={s.logoRow}>
            <img src={logo} alt="" className={s.logoImg} />
            <span className={s.brandName}>
              BookOps
            </span>
          </Link>

          <h1 className={s.mainHeading}>
            A calm booking desk for{" "}
            <span className={s.gradientText}>small businesses.</span>
          </h1>
          <p className={s.subtitle}>
            Create your business profile, add services, set availability, and
            share one clean booking link.
          </p>

          <div className={s.featureGrid}>
            <div className={s.featureCard}>
              <div className={s.featureIconWrapPurple}>
                <CalendarDays className={s.featureIconPurple} />
              </div>
              <div>
                <p className={s.featureTitle}>Easy Setup</p>
                <p className={s.featureDesc}>
                  Get started in minutes
                </p>
              </div>
            </div>
            <div className={s.featureCard}>
              <div className={s.featureIconWrapEmerald}>
                <Shield className={s.featureIconEmerald} />
              </div>
              <div>
                <p className={s.featureTitle}>Secure</p>
                <p className={s.featureDesc}>
                  Stripe-powered payments
                </p>
              </div>
            </div>
            <div className={s.featureCard}>
              <div className={s.featureIconWrapAmber}>
                <Zap className={s.featureIconAmber} />
              </div>
              <div>
                <p className={s.featureTitle}>Fast</p>
                <p className={s.featureDesc}>
                  Instant booking links
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Right: auth form */}
        <section className={s.formCard}>
          <h2 className={s.formHeading}>
            {text.title}
          </h2>
          <p className={s.formSubtitle}>
            {text.subtitle}
          </p>

          <form onSubmit={handleSubmit} className={s.form}>
            {isRegister && (
              <>
                <div>
                  <label className={s.inputLabel}>Name</label>
                  <div className={s.inputWrapper}>
                    <User className={s.inputIcon} />
                    <input
                      name="name"
                      value={form.name}
                      onChange={handleChange}
                      placeholder="Your full name"
                      className={s.inputField}
                    />
                  </div>
                </div>

                <div>
                  <label className={s.inputLabel}>Business Name</label>
                  <div className={s.inputWrapper}>
                    <Building2 className={s.inputIcon} />
                    <input
                      name="businessName"
                      value={form.businessName}
                      onChange={handleChange}
                      placeholder="Your business name"
                      className={s.inputField}
                    />
                  </div>
                </div>
              </>
            )}

            <div>
              <label className={s.inputLabel}>Email</label>
              <div className={s.inputWrapper}>
                <Mail className={s.inputIcon} />
                <input
                  name="email"
                  type="email"
                  value={form.email}
                  onChange={handleChange}
                  placeholder="you@example.com"
                  className={s.inputField}
                />
              </div>
            </div>

            {(isRegister || isReset) && (
              <div className={s.otpContainer}>
                <label className={s.otpLabel}>
                  Email verification code
                </label>
                <div className={s.otpGrid}>
                  <input
                    name="emailOtp"
                    type="text"
                    inputMode="numeric"
                    value={form.emailOtp}
                    onChange={handleChange}
                    className={s.otpField}
                    placeholder="Enter 6-digit code"
                    autoComplete="one-time-code"
                    pattern="[0-9]*"
                  />
                  {otpVerified ? (
                    <button
                      type="button"
                      disabled
                      className={s.otpVerifiedButton}
                    >
                      <BadgeCheck className={s.otpVerifiedIcon} />
                      Verified
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={sendOtp}
                      disabled={otpLoading || !form.email || otpCooldown > 0}
                      className={s.otpButton}
                    >
                      {otpLoading
                        ? "Sending..."
                        : otpCooldown > 0
                          ? `Resend code (${otpCooldown}s)`
                          : otpSentTo === form.email.trim().toLowerCase()
                            ? "Resend code"
                            : "Send code"}
                    </button>
                  )}
                </div>
              </div>
            )}

            <div>
              <label className={s.inputLabel}>{isReset ? "New password" : "Password"}</label>
              <div className={s.inputWrapper}>
                <Lock className={s.inputIcon} />
                <input
                  name="password"
                  type="password"
                  value={form.password}
                  onChange={handleChange}
                  placeholder={mode === "login" ? "••••••••" : "At least 8 characters"}
                  minLength={mode === "login" ? undefined : 8}
                  autoComplete={mode === "login" ? "current-password" : "new-password"}
                  className={s.inputField}
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className={s.submitBtn}
            >
              {loading ? "Please wait..." : text.button}
              <ArrowRight className={s.submitIcon} />
            </button>

            {message && (
              <p className={s.message}>
                {message}
              </p>
            )}
          </form>

          <div className="flex flex-wrap justify-between gap-x-6">
            <button
              type="button"
              onClick={() => changeMode(mode === "login" ? "register" : "login")}
              className={s.toggleMode}
            >
              {mode === "login"
                ? "Need an account? Register"
                : "Already have an account? Log in"}
            </button>
            {mode === "login" && (
              <button
                type="button"
                onClick={() => changeMode("reset")}
                className={s.toggleMode}
              >
                Forgot password?
              </button>
            )}
          </div>

          <div className={demoStyles.tryBox}>
            <button
              type="button"
              onClick={openDemo}
              disabled={loading}
              className={demoStyles.tryButton}
            >
              <FlaskConical className={demoStyles.tryIcon} aria-hidden="true" />
              Try the demo
            </button>
            <p className={demoStyles.tryText}>
              No sign-up. You get your own sample business for 2 hours.
            </p>
          </div>
        </section>
      </div>
      <div className={s.footerLinks}>
        <Link to="/privacy" className={s.footerLink}>Privacy Policy</Link>
        <Link to="/terms" className={s.footerLink}>Terms of Service</Link>
      </div>
    </div>
  );
}
