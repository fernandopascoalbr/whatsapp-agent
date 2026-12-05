import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardTitle,
  cn,
  Input,
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../src/shared/ui';

describe('componentes comuns', () => {
  afterEach(cleanup);

  it('Alert mantém o papel pedido, para ser anunciado, com o texto', () => {
    render(
      <>
        <Alert role="alert" variant="destructive">
          falha
        </Alert>
        <Alert role="status">orientação</Alert>
      </>,
    );
    expect(screen.getByRole('alert').textContent).toBe('falha');
    expect(screen.getByRole('status').textContent).toBe('orientação');
  });

  it('estados são texto, com a cor como reforço', () => {
    render(
      <>
        <Badge variant="success">disponível</Badge>
        <Badge variant="destructive">indisponível</Badge>
      </>,
    );
    const [ok, down] = [screen.getByText('disponível'), screen.getByText('indisponível')];
    expect(ok.className).toContain('bg-success');
    expect(down.className).toContain('bg-destructive');
  });

  it('botão e campo têm nome acessível e 44 px de altura mínima em telas estreitas', () => {
    render(
      <>
        <Label>
          Nome
          <Input type="password" />
        </Label>
        <Button type="submit">Enviar</Button>
        <Button variant="secondary">Outro</Button>
      </>,
    );
    const field = screen.getByLabelText('Nome');
    const submit = screen.getByRole('button', { name: 'Enviar' });
    for (const control of [field, submit, screen.getByRole('button', { name: 'Outro' })]) {
      expect(control.className).toContain('min-h-11');
    }
    expect(submit.getAttribute('type')).toBe('submit');
    // Sem `type`, um botão dentro de um formulário o enviaria.
    expect(screen.getByRole('button', { name: 'Outro' }).getAttribute('type')).toBe('button');
  });

  it('tabela semântica, com cabeçalhos de coluna', () => {
    render(
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Coluna</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>valor</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );
    expect(screen.getByRole('table')).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Coluna' }).getAttribute('scope')).toBe('col');
    expect(screen.getByRole('cell').textContent).toBe('valor');
  });

  it('bloco de conteúdo pode ser uma região com nome', () => {
    render(
      <Card aria-label="Área">
        <CardTitle>Título</CardTitle>
      </Card>,
    );
    expect(screen.getByRole('region', { name: 'Área' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Título' })).toBeTruthy();
  });

  it('cn junta classes e a última vence no mesmo papel', () => {
    const absent: string | undefined = undefined;
    expect(cn('bg-card p-4', absent, 'p-2')).toBe('bg-card p-2');
  });
});
