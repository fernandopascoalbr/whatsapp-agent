import type { Notices } from './api';

export function NoticesTable({ notices }: { notices: Notices }) {
  const entries = Object.entries(notices.types);
  if (entries.length === 0) return <p>Nenhum aviso recebido.</p>;
  return (
    <table>
      <thead>
        <tr>
          <th>Tipo</th>
          <th>Último recebimento</th>
          <th>Quantidade</th>
        </tr>
      </thead>
      <tbody>
        {entries.map(([type, entry]) => (
          <tr key={type}>
            <td>{type}</td>
            <td>{new Date(entry.lastReceivedAt).toLocaleString('pt-BR')}</td>
            <td>{entry.count}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
