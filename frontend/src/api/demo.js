import client from './client';

export const startDemo = () => client.post('/demo');
export const getDemoPayment = (sessionId) => client.get(`/demo/payments/${sessionId}`);
export const payDemoPayment = (sessionId) => client.post(`/demo/payments/${sessionId}/pay`);
export const decideDemoWithdrawal = (id, status) => client.patch(`/demo/withdrawals/${id}`, { status });
