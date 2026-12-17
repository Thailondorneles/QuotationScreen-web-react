-- Handler POST calcularTributacao (módulo Unimed do ORDS), tipo plsql/block.
-- Item sem preço na lista da unidade (ORA-20007 da procedure) volta como indisponível
-- na unidade, em vez de derrubar o lote inteiro. Erros técnicos não expõem detalhes do Oracle.
DECLARE
    l_body       BLOB;
    l_input      JSON_OBJECT_T;
    l_rows       JSON_ARRAY_T;
    l_in_item    JSON_OBJECT_T;
    l_out_item   JSON_OBJECT_T;
    l_response   JSON_OBJECT_T := JSON_OBJECT_T();
    l_items      JSON_ARRAY_T := JSON_ARRAY_T();
    l_units      JSON_ARRAY_T := JSON_ARRAY_T();
    l_unit       JSON_OBJECT_T;
    l_item_clob  CLOB;
    l_response_clob CLOB;
    l_cod_cliente NUMBER;
    l_cod_oper NUMBER;
    l_cod_cond_pgto NUMBER;
    l_unidade NUMBER;
    l_selected NUMBER;
    l_key VARCHAR2(100);
    l_status NUMBER;
    l_error VARCHAR2(4000);
    l_value NUMBER;
    l_etapa VARCHAR2(200) := 'INICIO';
    l_seq NUMBER;

    e_sem_preco EXCEPTION;
    PRAGMA EXCEPTION_INIT(e_sem_preco, -20007);

    TYPE t_total IS RECORD (
        unidade NUMBER,
        venda NUMBER,
        iva NUMBER,
        com_iva NUMBER,
        frete_custo NUMBER,
        frete_nota NUMBER,
        sobra NUMBER,
        iva_pendente BOOLEAN,
        sobra_pendente BOOLEAN
    );
    TYPE t_totais IS TABLE OF t_total INDEX BY VARCHAR2(100);
    l_totais t_totais;
    TYPE t_seqs IS TABLE OF BOOLEAN INDEX BY VARCHAR2(100);
    l_seqs t_seqs;

    PROCEDURE responder(p_json CLOB, p_status NUMBER) IS
        l_pos PLS_INTEGER := 1;
    BEGIN
        owa_util.status_line(p_status, CASE p_status WHEN 200 THEN 'OK'
            WHEN 400 THEN 'Bad Request' ELSE 'Internal Server Error' END, FALSE);
        owa_util.mime_header('application/json', TRUE, 'UTF-8');
        WHILE l_pos <= DBMS_LOB.GETLENGTH(p_json) LOOP
            htp.prn(DBMS_LOB.SUBSTR(p_json, 8000, l_pos));
            l_pos := l_pos + 8000;
        END LOOP;
    END;

    -- Mesmo formato de um item sem tributação: a tela desmarca e bloqueia a linha
    -- só nessa unidade e o envio ao ERP continua barrado por statusIva PENDENTE.
    FUNCTION item_sem_preco(p_in JSON_OBJECT_T, p_selecionado NUMBER) RETURN JSON_OBJECT_T IS
        l_item     JSON_OBJECT_T := JSON_OBJECT_T();
        l_tributos JSON_OBJECT_T := JSON_OBJECT_T();
        l_bases    JSON_OBJECT_T := JSON_OBJECT_T();
        l_zero     JSON_OBJECT_T;
        TYPE t_nomes IS TABLE OF VARCHAR2(30);
        l_nomes t_nomes := t_nomes('icms', 'ipi', 'fcp', 'difal', 'st', 'pis', 'cofins',
                                   'icmsDesonerado', 'cbs', 'ibsUf', 'ibsMun');
        l_campos t_nomes := t_nomes('venda', 'freteIpi', 'freteIcms', 'ipiIcms', 'baseIcmsSemIva', 'ivaIcms',
                                    'freteSubstituicao', 'ipiSubstituicao', 'baseStInicial', 'indiceSt',
                                    'fretePisCofins', 'ipiPisCofins', 'icmsAbatidoPisCofins');
    BEGIN
        l_item.put('seq', p_in.get_number('seq'));
        l_item.put('codItem', p_in.get_number('codItem'));
        l_item.put('codUnidade', p_in.get_number('codUnidade'));
        l_item.put('quantidade', p_in.get_number('quantidade'));
        l_item.put('selecionado', p_selecionado = 1);
        l_item.put_null('precoUnitarioOriginal');
        l_item.put_null('precoUnitarioNegociado');
        l_item.put('valorVendaTotal', 0);
        l_item.put('custoUnitarioMedio', p_in.get_number('custoUnitarioMedio'));
        l_item.put('valorCustoTotal', 0);
        l_item.put_null('codListaPreco');
        l_item.put('semTributacao', TRUE);
        l_item.put('semPreco', TRUE);
        l_item.put('statusIva', 'PENDENTE');
        l_item.put('motivoIvaPendente', 'SEM_PRECO');
        l_item.put('icmsProvisorio', TRUE);
        FOR i IN 1 .. l_nomes.COUNT LOOP
            l_zero := JSON_OBJECT_T();
            l_zero.put('baseCalculo', 0);
            l_zero.put('aliquotaAplicada', 0);
            l_zero.put('valor', 0);
            l_tributos.put(l_nomes(i), l_zero);
        END LOOP;
        l_item.put('tributos', l_tributos);
        FOR i IN 1 .. l_campos.COUNT LOOP
            l_bases.put(l_campos(i), 0);
        END LOOP;
        l_bases.put_null('origemBaseSt');
        l_item.put('componentesBases', l_bases);
        l_item.put('freteCustoRateado', NVL(p_in.get_number('freteCustoRateado'), 0));
        l_item.put('freteCobradoNaNota', NVL(p_in.get_number('freteCobradoNaNota'), 0));
        l_item.put('freteConsideradoNaSobra', 0);
        l_item.put('tipoCobranca', NVL(p_in.get_string('tipoCobranca'), 'CIF'));
        l_item.put_null('totalIva');
        l_item.put_null('totalComIva');
        l_item.put('totalImpostos', 0);
        l_item.put('impostosSobreSobra', 0);
        l_item.put('sobraBruta', 0);
        l_item.put('sobraReal', 0);
        l_item.put('sobraPercentual', 0);
        RETURN l_item;
    END;
BEGIN
    l_etapa := 'LEITURA_BODY';
    l_body := :body;
    IF NVL(DBMS_LOB.GETLENGTH(l_body), 0) = 0 THEN
        RAISE_APPLICATION_ERROR(-20020, 'Body JSON vazio.');
    END IF;
    l_etapa := 'PARSE_JSON';
    BEGIN
        l_input := JSON_OBJECT_T.parse(l_body);
        l_rows := l_input.get_array('itens');
        l_cod_cliente := l_input.get_number('codCliente');
        l_cod_oper := l_input.get_number('codOper');
        l_cod_cond_pgto := l_input.get_number('codCondPgto');
    END;
    IF l_rows IS NULL OR l_cod_cliente IS NULL OR l_cod_oper IS NULL OR l_cod_cond_pgto IS NULL THEN
        RAISE_APPLICATION_ERROR(-20021, 'Informe cliente, operacao, condicao e itens.');
    END IF;
    IF l_rows.get_size = 0 OR l_rows.get_size > 500 THEN
        RAISE_APPLICATION_ERROR(-20022, 'Informe de 1 a 500 itens por requisicao.');
    END IF;

    FOR i IN 0 .. l_rows.get_size - 1 LOOP
        l_etapa := 'LEITURA_ITEM_' || i;
        l_seq := NULL;
        l_in_item := TREAT(l_rows.get(i) AS JSON_OBJECT_T);
        IF l_in_item IS NULL THEN
            RAISE_APPLICATION_ERROR(-20023, 'Cada item deve ser um objeto JSON.');
        END IF;
        l_unidade := l_in_item.get_number('codUnidade');
        l_selected := NVL(l_in_item.get_number('selecionado'), 1);
        IF l_in_item.get_number('seq') IS NULL THEN
            RAISE_APPLICATION_ERROR(-20024, 'Informe seq numerico para cada linha.');
        END IF;

        l_seq := l_in_item.get_number('seq');
        IF l_seqs.EXISTS(TO_CHAR(l_seq)) THEN
            RAISE_APPLICATION_ERROR(-20024, 'Seq duplicado.');
        END IF;
        l_seqs(TO_CHAR(l_seq)) := TRUE;
        IF l_unidade IS NULL OR l_in_item.get_number('codItem') IS NULL
           OR l_in_item.get_number('quantidade') IS NULL
           OR l_selected NOT IN (0, 1) THEN
            RAISE_APPLICATION_ERROR(-20023, 'Informe unidade, item, quantidade e selecao valida.');
        END IF;
        l_etapa := 'CHAMADA_PROCEDURE';
        l_item_clob := NULL;
        BEGIN
            NL.PRC_CALCULA_PRECO_E_TRIBUTOS(
                p_cod_item             => l_in_item.get_number('codItem'),
                p_cod_cond_pgto        => l_cod_cond_pgto,
                p_cod_unidade          => l_unidade,
                p_cod_oper             => l_cod_oper,
                p_cod_pessoa_in        => l_cod_cliente,
                p_quantidade           => l_in_item.get_number('quantidade'),
                p_resultado            => l_item_clob,
                p_preco_negociado      => l_in_item.get_number('precoUnitarioNegociado'),
                p_custo_unitario_medio => l_in_item.get_number('custoUnitarioMedio'),
                p_frete_custo_rateado  => NVL(l_in_item.get_number('freteCustoRateado'), 0),
                p_frete_cobrado_nota   => NVL(l_in_item.get_number('freteCobradoNaNota'), 0),
                p_tipo_cobranca        => NVL(l_in_item.get_string('tipoCobranca'), 'CIF'),
                p_frete_fixo_rateado   => l_in_item.get_number('freteFixoRateado'),
                p_seq                  => l_in_item.get_number('seq'),
                p_selecionado          => l_selected
            );
            l_etapa := 'PARSE_RETORNO_PROCEDURE';
            l_out_item := JSON_OBJECT_T.parse(l_item_clob);
        EXCEPTION
            WHEN e_sem_preco THEN
                l_out_item := item_sem_preco(l_in_item, l_selected);
        END;
        l_items.append(l_out_item);

        l_etapa := 'TOTALIZACAO_ITEM';
        IF l_selected = 1 THEN
            l_key := TO_CHAR(l_unidade);
            IF NOT l_totais.EXISTS(l_key) THEN
                l_totais(l_key).unidade := l_unidade;
                l_totais(l_key).venda := 0;
                l_totais(l_key).iva := 0;
                l_totais(l_key).com_iva := 0;
                l_totais(l_key).frete_custo := 0;
                l_totais(l_key).frete_nota := 0;
                l_totais(l_key).sobra := 0;
                l_totais(l_key).iva_pendente := FALSE;
                l_totais(l_key).sobra_pendente := FALSE;
            END IF;
            l_totais(l_key).venda := l_totais(l_key).venda + l_out_item.get_number('valorVendaTotal');
            l_totais(l_key).frete_custo := l_totais(l_key).frete_custo + l_out_item.get_number('freteCustoRateado');
            l_totais(l_key).frete_nota := l_totais(l_key).frete_nota + l_out_item.get_number('freteCobradoNaNota');
            l_value := l_out_item.get_number('totalIva');
            IF l_value IS NULL THEN
                l_totais(l_key).iva_pendente := TRUE;
            ELSE
                l_totais(l_key).iva := l_totais(l_key).iva + l_value;
                l_totais(l_key).com_iva := l_totais(l_key).com_iva + l_out_item.get_number('totalComIva');
            END IF;
            l_value := l_out_item.get_number('sobraReal');
            IF l_value IS NULL THEN
                l_totais(l_key).sobra_pendente := TRUE;
            ELSE
                l_totais(l_key).sobra := l_totais(l_key).sobra + l_value;
            END IF;
        END IF;
        IF DBMS_LOB.ISTEMPORARY(l_item_clob) = 1 THEN
            DBMS_LOB.FREETEMPORARY(l_item_clob);
        END IF;
    END LOOP;

    l_etapa := 'TOTALIZACAO_UNIDADES';
    l_key := l_totais.FIRST;
    WHILE l_key IS NOT NULL LOOP
        l_unit := JSON_OBJECT_T();
        l_unit.put('codUnidade', l_totais(l_key).unidade);
        l_unit.put('valorVendaTotal', l_totais(l_key).venda);
        l_unit.put('freteCustoRateado', l_totais(l_key).frete_custo);
        l_unit.put('freteCobradoNaNota', l_totais(l_key).frete_nota);
        l_unit.put_null('fretePercentual');
        IF l_totais(l_key).iva_pendente THEN
            l_unit.put_null('totalIva');
            l_unit.put_null('totalComIva');
            l_unit.put('statusIva', 'PENDENTE');
        ELSE
            l_unit.put('totalIva', l_totais(l_key).iva);
            l_unit.put('totalComIva', l_totais(l_key).com_iva);
            l_unit.put('statusIva', 'CALCULADO');
        END IF;
        IF l_totais(l_key).sobra_pendente THEN
            l_unit.put_null('sobraReal');
            l_unit.put_null('sobraPercentual');
        ELSE
            l_unit.put('sobraReal', l_totais(l_key).sobra);
            l_unit.put('sobraPercentual', CASE WHEN l_totais(l_key).venda = 0 THEN 0
                ELSE l_totais(l_key).sobra / l_totais(l_key).venda * 100 END);
        END IF;
        l_units.append(l_unit);
        l_key := l_totais.NEXT(l_key);
    END LOOP;
    l_response.put('status', 'OK');
    l_response.put('items', l_items);
    l_response.put('totaisUnidade', l_units);
    l_etapa := 'SERIALIZACAO_RESPOSTA';
    l_response_clob := l_response.to_clob();
    l_etapa := 'ENVIO_RESPOSTA';
    responder(l_response_clob, 200);
EXCEPTION
    WHEN OTHERS THEN
        l_status := SQLCODE;
        l_error  := SQLERRM;
        l_response := JSON_OBJECT_T();
        l_response.put('status', 'ERRO');
        IF l_status BETWEEN -20999 AND -20000 THEN
            -- Erro de negócio do handler ou da procedure: o usuário precisa ler a mensagem.
            l_response.put('erro', REGEXP_REPLACE(l_error, '^ORA-[0-9]+: '));
        ELSIF l_etapa = 'PARSE_JSON' THEN
            l_response.put('erro', 'JSON da requisicao invalido.');
        ELSE
            -- Erro técnico: não expõe SQLCODE, SQLERRM nem backtrace.
            l_response.put('erro', 'Erro interno no calculo tributario (etapa ' || l_etapa
                || CASE WHEN l_seq IS NOT NULL THEN ', seq ' || l_seq END || ').');
        END IF;
        responder(l_response.to_clob(), CASE WHEN l_status BETWEEN -20024 AND -20020
              OR l_etapa = 'PARSE_JSON' THEN 400 ELSE 500 END);
END;
