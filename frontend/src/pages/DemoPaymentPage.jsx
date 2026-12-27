import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { FlaskConical } from "lucide-react";
import { getDemoPayment, payDemoPayment } from "../api/demo";
import { demoPaymentPageStyles as s } from "../assets/dummyStyles";

const formatMoney = (amount = 0) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(
    amount / 100,
  );

export default function DemoPaymentPage() {
  const { sessionId } = useParams();
  const [payment, setPayment] = useState(null);
  const [message, setMessage] = useState("");
  const [paying, setPaying] = useState(false);

  useEffect(() => {
    getDemoPayment(sessionId)
      .then(({ data }) => setPayment(data.payment))
      .catch((error) =>
        setMessage(error.response?.data?.message || "Could not load this payment"),
      );
  }, [sessionId]);

  const pay = async () => {
    setPaying(true);
    setMessage("");
    try {
      const { data } = await payDemoPayment(sessionId);
      window.location.assign(data.redirectUrl);
    } catch (error) {
      setMessage(error.response?.data?.message || "Could not complete the payment");
      setPaying(false);
    }
  };

  return (
    <div className={s.container}>
      <main className={s.card}>
        <p className={s.notice}>
          <FlaskConical className={s.noticeIcon} aria-hidden="true" />
          Demo payment. No real money is taken.
        </p>

        {payment && (
          <>
            <h1 className={s.amount}>{formatMoney(payment.amount)}</h1>
            <p className={s.service}>
              {payment.serviceName} at {payment.businessName}
            </p>
            <p className={s.time}>
              {payment.date}, {payment.startTime} - {payment.endTime}
            </p>

            {payment.isOpen ? (
              <div className={s.actions}>
                <button type="button" onClick={pay} disabled={paying} className={s.payButton}>
                  {paying ? "Please wait..." : "Pretend to pay"}
                </button>
                <a href={payment.cancelUrl} className={s.cancelButton}>
                  Cancel and go back
                </a>
              </div>
            ) : (
              <p className={s.message}>This payment page is closed.</p>
            )}
          </>
        )}

        {message && <p className={s.message}>{message}</p>}
      </main>
    </div>
  );
}
