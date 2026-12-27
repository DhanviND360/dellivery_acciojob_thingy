import Link from 'next/link';
import { Logo } from '@/components/ui';
export default function Home() {
  return <div className="hero"><Logo /><div className="split"><div><h1>NDR Rescue</h1><p className="sub">Recover failed deliveries on chat, in the customer’s language</p>
    <p className="lead">When a delivery fails, the agent messages the customer, fixes the address, slot or payment, and updates the TMS. Your desk sees every chat and can step in.</p>
    <Link className="btn dark" href="/console">Go to Ops Console →</Link></div>
    <div className="demo" aria-label="Example conversation"><div className="top">Dellivery</div><div className="chat">
      <div className="b in">Hi Kavya, our courier could not reach you. When should we try again?</div><div className="b out">kal shaam ko bhej do</div>
      <div className="b in">{'Please confirm kijiye:\n🚚 Delivery: kal, shaam'}</div><div className="b out">haan sahi hai</div><div className="b in">Ho gaya ✅ Aapki delivery kal shaam ke liye book ho gayi hai.</div></div></div></div></div>;
}
