import { unimedApi } from '../../config/apis';
import { andamentoAtual } from '../../domain/demandaContratos/meuPainel';
import { carregarAtividadesDaCarteira, salvarAtividade } from './atividades';

jest.mock('../../config/apis', () => ({ unimedApi: { get: jest.fn(), post: jest.fn() } }));

const proposta = { tipo: 'PROPOSTA', data: '2026-12-04', unidade: '', texto: 'Anotação', marcas: ['MARCA'], minutos: 0 };

test('registra uma proposta apresentada com o contrato antigo e mantém o andamento ao recarregar', async () => {
    unimedApi.post.mockImplementationOnce(async (_rota, dados) => {
        if (dados.sta_andamento !== undefined) throw new Error('O handler anterior exige que propostas sejam gravadas sem andamento');
        return { data: { seq_atividade: 41 } };
    });
    unimedApi.get.mockResolvedValueOnce({ data: { items: [{
        seq_atividade: 41, cod_cliente: 10, dta_atividade: proposta.data, tip_atividade: 'PROPOSTA', sta_andamento: null
    }] } });

    await expect(salvarAtividade('10', { ...proposta, transicoes: [{ status: 'APRESENTADO' }] })).resolves.toBe(41);
    expect(unimedApi.post).toHaveBeenLastCalledWith('atividades', expect.objectContaining({
        tip_atividade: 'PROPOSTA', txt_anotacao: 'Anotação', marcas_json: ['MARCA']
    }), { params: { cod_cliente: '10' } });
    const [atividade] = await carregarAtividadesDaCarteira('123');
    expect(andamentoAtual(atividade)).toBe('APRESENTADO');
});

test.each([['PROPOSTA', 'FECHADO'], ['PROPOSTA', 'PERDIDO'], ['NEGOCIACAO', 'EM_ANDAMENTO']])(
    'envia o andamento %s %s quando informado', async (tipo, status) => {
        unimedApi.post.mockResolvedValueOnce({ data: { seq_atividade: 42 } });
        await salvarAtividade('10', { ...proposta, tipo, transicoes: [{ status }] });
        expect(unimedApi.post).toHaveBeenLastCalledWith('atividades', expect.objectContaining({
            tip_atividade: tipo, sta_andamento: status
        }), { params: { cod_cliente: '10' } });
    }
);
