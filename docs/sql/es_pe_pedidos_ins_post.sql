DECLARE
    l_body                  CLOB := TO_CLOB(:body);
    l_json                  APEX_JSON.T_VALUES;
    v_num_seq_pedido        ES_PE_PEDIDOS.NUM_SEQ_PEDIDO%TYPE;
    v_cod_cliente           ES_PE_PEDIDOS.COD_CLIENTE%TYPE;
    v_cod_rep               ES_PE_PEDIDOS.COD_REP%TYPE;
    v_des_consultor         ES_PE_PEDIDOS.DES_CONSULTOR%TYPE;
    v_cod_oper              ES_PE_PEDIDOS.COD_OPER%TYPE;
    v_cod_cond_pgto         ES_PE_PEDIDOS.COD_COND_PGTO%TYPE;
    v_ind_consumidor        ES_PE_PEDIDOS.IND_CONSUMIDOR%TYPE;
    v_cod_modalidade        ES_PE_PEDIDOS.COD_MODALIDADE%TYPE;
    v_tip_frete             ES_PE_PEDIDOS.TIP_FRETE%TYPE;
    v_ind_destaque_frete    ES_PE_PEDIDOS.IND_DESTAQUE_FRETE%TYPE;
    v_vlr_frete             ES_PE_PEDIDOS.VLR_FRETE%TYPE;
    v_des_num_oc_cliente    ES_PE_PEDIDOS.DES_NUM_OC_CLIENTE%TYPE;
    v_cod_cliente_remessa   ES_PE_PEDIDOS.COD_CLIENTE_REMESSA%TYPE;
    v_cod_oper_remessa      ES_PE_PEDIDOS.COD_OPER_REMESSA%TYPE;
    v_dta_carga             ES_PE_PEDIDOS.DTA_CARGA%TYPE;
    v_cod_portador_matriz   ES_PE_PEDIDOS.COD_PORTADOR_MATRIZ%TYPE;
    v_cod_portador_filial   ES_PE_PEDIDOS.COD_PORTADOR_FILIAL%TYPE;
    v_cod_posicao_matriz    ES_PE_PEDIDOS.COD_POSICAO_MATRIZ%TYPE;
    v_cod_posicao_filial    ES_PE_PEDIDOS.COD_POSICAO_FILIAL%TYPE;
    v_versao_atual          ES_PE_PEDIDOS.COD_VERS_COTACAO%TYPE;
    v_ultima_versao         ES_PE_PEDIDOS.COD_VERS_COTACAO%TYPE;
    v_status_atual          ES_PE_PEDIDOS.STATUS_COTACAO%TYPE;
    v_dta_emissao           ES_PE_PEDIDOS.DTA_EMISSAO%TYPE;
    v_versao_origem         NUMBER;
    v_versao_esperada       NUMBER;
    v_origem_existe         NUMBER;
    v_acao                  VARCHAR2(30);

BEGIN
    APEX_JSON.PARSE(p_values => l_json, p_source => l_body);

    v_num_seq_pedido      := APEX_JSON.GET_NUMBER(p_values => l_json, p_path => 'numSeqPedido');
    v_cod_cliente         := APEX_JSON.GET_NUMBER(p_values => l_json, p_path => 'codCliente');
    v_cod_rep             := APEX_JSON.GET_NUMBER(p_values => l_json, p_path => 'codRep');
    v_des_consultor       := APEX_JSON.GET_VARCHAR2(p_values => l_json, p_path => 'desConsultor');
    v_cod_oper            := APEX_JSON.GET_NUMBER(p_values => l_json, p_path => 'codOper');
    v_cod_cond_pgto       := APEX_JSON.GET_NUMBER(p_values => l_json, p_path => 'codCondPgto');
    v_ind_consumidor      := NVL(APEX_JSON.GET_NUMBER(p_values => l_json, p_path => 'indConsumidor'), 0);
    v_cod_modalidade      := NVL(APEX_JSON.GET_NUMBER(p_values => l_json, p_path => 'codModalidade'), 2);
    v_tip_frete           := NVL(APEX_JSON.GET_NUMBER(p_values => l_json, p_path => 'tipFrete'), 0);
    v_ind_destaque_frete  := NVL(APEX_JSON.GET_NUMBER(p_values => l_json, p_path => 'indDestaqueFrete'), 0);
    v_vlr_frete           := NVL(APEX_JSON.GET_NUMBER(p_values => l_json, p_path => 'vlrFrete'), 100);
    v_des_num_oc_cliente  := APEX_JSON.GET_VARCHAR2(p_values => l_json, p_path => 'desNumOcCliente');
    v_cod_cliente_remessa := APEX_JSON.GET_NUMBER(p_values => l_json, p_path => 'codClienteRemessa');
    v_cod_oper_remessa    := APEX_JSON.GET_NUMBER(p_values => l_json, p_path => 'codOperRemessa');
    v_cod_portador_matriz := APEX_JSON.GET_NUMBER(p_values => l_json, p_path => 'codPortadorMatriz');
    v_cod_portador_filial := APEX_JSON.GET_NUMBER(p_values => l_json, p_path => 'codPortadorFilial');
    v_cod_posicao_matriz  := APEX_JSON.GET_NUMBER(p_values => l_json, p_path => 'codPosicaoMatriz');
    v_cod_posicao_filial  := APEX_JSON.GET_NUMBER(p_values => l_json, p_path => 'codPosicaoFilial');
    v_dta_carga           := TO_DATE(APEX_JSON.GET_VARCHAR2(p_values => l_json, p_path => 'dtaCarga'), 'YYYY-MM-DD');
    v_versao_origem       := APEX_JSON.GET_NUMBER(p_values => l_json, p_path => 'versaoOrigem');
    v_versao_esperada     := APEX_JSON.GET_NUMBER(p_values => l_json, p_path => 'versaoEsperada');

    IF v_num_seq_pedido IS NULL THEN RAISE_APPLICATION_ERROR(-20001, 'numSeqPedido é obrigatório'); END IF;
    IF v_cod_cliente IS NULL THEN RAISE_APPLICATION_ERROR(-20002, 'codCliente é obrigatório'); END IF;
    IF v_cod_oper IS NULL THEN RAISE_APPLICATION_ERROR(-20003, 'codOper é obrigatório'); END IF;
    IF v_cod_cond_pgto IS NULL THEN RAISE_APPLICATION_ERROR(-20004, 'codCondPgto é obrigatório'); END IF;

    IF v_versao_origem IS NOT NULL OR v_versao_esperada IS NOT NULL THEN
        IF v_versao_origem IS NULL OR v_versao_esperada IS NULL
           OR v_versao_origem < 1 OR v_versao_origem != TRUNC(v_versao_origem)
           OR v_versao_esperada < 1 OR v_versao_esperada != TRUNC(v_versao_esperada) THEN
            RAISE_APPLICATION_ERROR(-20005, 'Informe a versão de origem e a versão atual esperada.');
        END IF;
    END IF;

    SELECT MAX(COD_VERS_COTACAO)
      INTO v_versao_atual
      FROM ES_PE_PEDIDOS
     WHERE NUM_SEQ_PEDIDO = v_num_seq_pedido;

    IF v_versao_atual IS NOT NULL THEN
        SELECT STATUS_COTACAO, DTA_EMISSAO
          INTO v_status_atual, v_dta_emissao
          FROM ES_PE_PEDIDOS
         WHERE NUM_SEQ_PEDIDO = v_num_seq_pedido
           AND COD_VERS_COTACAO = v_versao_atual
           FOR UPDATE;

        SELECT MAX(COD_VERS_COTACAO)
          INTO v_ultima_versao
          FROM ES_PE_PEDIDOS
         WHERE NUM_SEQ_PEDIDO = v_num_seq_pedido;

        IF v_ultima_versao != v_versao_atual THEN
            RAISE_APPLICATION_ERROR(-20006, 'A cotação recebeu outra versão durante a gravação.');
        END IF;
    END IF;

    IF v_versao_origem IS NOT NULL THEN
        IF v_versao_atual IS NULL OR v_versao_atual != v_versao_esperada THEN
            RAISE_APPLICATION_ERROR(-20006, 'A versão atual da cotação mudou. Abra o histórico novamente.');
        END IF;

        SELECT COUNT(*)
          INTO v_origem_existe
          FROM ES_PE_PEDIDOS
         WHERE NUM_SEQ_PEDIDO = v_num_seq_pedido
           AND COD_VERS_COTACAO = v_versao_origem;

        IF v_origem_existe != 1 THEN
            RAISE_APPLICATION_ERROR(-20007, 'A versão de origem não existe para esta cotação.');
        END IF;
    END IF;

    IF v_versao_atual IS NOT NULL AND v_status_atual = 0 AND v_versao_origem IS NULL THEN
        v_acao := 'UPDATE';

        UPDATE ES_PE_PEDIDOS
           SET DTA_ULT_ALT         = SYSDATE,
               COD_CLIENTE         = v_cod_cliente,
               COD_REP             = v_cod_rep,
               DES_CONSULTOR       = v_des_consultor,
               COD_OPER            = v_cod_oper,
               COD_COND_PGTO       = v_cod_cond_pgto,
               IND_CONSUMIDOR      = v_ind_consumidor,
               COD_MODALIDADE      = v_cod_modalidade,
               TIP_FRETE           = v_tip_frete,
               IND_DESTAQUE_FRETE  = v_ind_destaque_frete,
               VLR_FRETE           = v_vlr_frete,
               DES_NUM_OC_CLIENTE  = v_des_num_oc_cliente,
               COD_CLIENTE_REMESSA = v_cod_cliente_remessa,
               COD_OPER_REMESSA    = v_cod_oper_remessa,
               DTA_CARGA           = v_dta_carga,
               COD_PORTADOR_MATRIZ = v_cod_portador_matriz,
               COD_PORTADOR_FILIAL = v_cod_portador_filial,
               COD_POSICAO_MATRIZ  = v_cod_posicao_matriz,
               COD_POSICAO_FILIAL  = v_cod_posicao_filial
         WHERE NUM_SEQ_PEDIDO = v_num_seq_pedido
           AND COD_VERS_COTACAO = v_versao_atual;
    ELSE
        IF v_versao_atual IS NULL THEN
            v_acao := 'INSERT';
            v_dta_emissao := SYSDATE;
        ELSE
            v_acao := 'NEW_VERSION';
        END IF;
        v_versao_atual := NVL(v_versao_atual, 0) + 1;
        v_status_atual := 0;

        INSERT INTO ES_PE_PEDIDOS (
            NUM_SEQ_PEDIDO, NUM_PEDIDO_MATRIZ, NUM_PEDIDO_FILIAL, DTA_EMISSAO, DTA_ULT_ALT,
            COD_CLIENTE, COD_REP, DES_CONSULTOR, COD_OPER, COD_COND_PGTO,
            IND_CONSUMIDOR, COD_MODALIDADE, TIP_FRETE, IND_DESTAQUE_FRETE, VLR_FRETE,
            DES_NUM_OC_CLIENTE, COD_CLIENTE_REMESSA, COD_OPER_REMESSA, COD_VERS_COTACAO, STATUS_COTACAO,
            DTA_CARGA, COD_PORTADOR_MATRIZ, COD_PORTADOR_FILIAL, COD_POSICAO_MATRIZ, COD_POSICAO_FILIAL
        ) VALUES (
            v_num_seq_pedido, NULL, NULL, v_dta_emissao, SYSDATE,
            v_cod_cliente, v_cod_rep, v_des_consultor, v_cod_oper, v_cod_cond_pgto,
            v_ind_consumidor, v_cod_modalidade, v_tip_frete, v_ind_destaque_frete, v_vlr_frete,
            v_des_num_oc_cliente, v_cod_cliente_remessa, v_cod_oper_remessa, v_versao_atual, v_status_atual,
            v_dta_carga, v_cod_portador_matriz, v_cod_portador_filial, v_cod_posicao_matriz, v_cod_posicao_filial
        );
    END IF;

    APEX_JSON.OPEN_OBJECT;
    APEX_JSON.WRITE('success', TRUE);
    APEX_JSON.WRITE('action', v_acao);
    APEX_JSON.WRITE('numSeqPedido', v_num_seq_pedido);
    APEX_JSON.WRITE('versaoAtual', v_versao_atual);
    APEX_JSON.WRITE('statusCotacao', v_status_atual);
    APEX_JSON.CLOSE_OBJECT;
EXCEPTION
    WHEN OTHERS THEN
        ROLLBACK;
        APEX_JSON.OPEN_OBJECT;
        APEX_JSON.WRITE('success', FALSE);
        APEX_JSON.WRITE('erro', SQLERRM);
        APEX_JSON.CLOSE_OBJECT;
END;
