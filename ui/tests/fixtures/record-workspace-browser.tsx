import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { CustomerWorkspace } from '../../components/customers/customer-workspace';
import { OrderWorkspace } from '../../components/orders/order-workspace';
import './record-browser-runtime';
function App(){return <><header data-app-header className="sticky top-0 z-30 h-16 border-b bg-slate-950 p-4 text-slate-100">Synthetic TraceKit browser regression</header><div className="tk-page"><React.Suspense fallback="Loading fixture">{location.pathname==='/orders'?<OrderWorkspace/>:<CustomerWorkspace/>}</React.Suspense></div></>};
createRoot(document.getElementById('root')!).render(<App/>);
