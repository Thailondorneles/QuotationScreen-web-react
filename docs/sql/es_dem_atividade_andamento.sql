DECLARE
    v_coluna NUMBER;
BEGIN
    SELECT COUNT(*) INTO v_coluna
      FROM user_tab_columns
     WHERE table_name = 'ES_DEM_ATIVIDADE' AND column_name = 'DTA_ANDAMENTO';

    IF v_coluna = 0 THEN
        EXECUTE IMMEDIATE 'ALTER TABLE ES_DEM_ATIVIDADE ADD (DTA_ANDAMENTO DATE)';
    END IF;
END;
/

-- A proposta passa a aceitar APRESENTADO, FECHADO e PERDIDO. NULL continua valendo
-- como apresentada (registros antigos e propostas criadas sem andamento).
-- Na negociação, o IS NOT NULL é necessário: um CHECK com NULL em IN (...) não recusa a linha.
ALTER TABLE ES_DEM_ATIVIDADE DROP CONSTRAINT ck_es_dem_ativ_andamento;

ALTER TABLE ES_DEM_ATIVIDADE ADD CONSTRAINT ck_es_dem_ativ_andamento CHECK (
    (tip_atividade = 'NEGOCIACAO'
        AND sta_andamento IS NOT NULL
        AND sta_andamento IN ('EM_ANDAMENTO', 'FECHADO', 'PERDIDO'))
    OR
    (tip_atividade = 'PROPOSTA'
        AND (sta_andamento IS NULL OR sta_andamento IN ('APRESENTADO', 'FECHADO', 'PERDIDO')))
    OR
    (tip_atividade NOT IN ('NEGOCIACAO', 'PROPOSTA') AND sta_andamento IS NULL)
);

CREATE OR REPLACE PROCEDURE es_dem_alterar_andamento (
    p_seq_atividade IN es_dem_atividade.seq_atividade%TYPE,
    p_cod_cliente IN es_dem_atividade.cod_cliente%TYPE,
    p_cod_rep_externo IN es_dem_atividade.cod_rep_externo%TYPE,
    p_anterior IN es_dem_atividade.sta_andamento%TYPE,
    p_andamento IN es_dem_atividade.sta_andamento%TYPE,
    p_dta_andamento OUT es_dem_atividade.dta_andamento%TYPE,
    p_http_status OUT NUMBER
) IS
    v_tipo es_dem_atividade.tip_atividade%TYPE;
    v_atual es_dem_atividade.sta_andamento%TYPE;
    v_aberto es_dem_atividade.sta_andamento%TYPE;
    v_registro es_dem_atividade.dta_atividade%TYPE;
BEGIN
    SELECT tip_atividade, sta_andamento, dta_atividade, dta_andamento
      INTO v_tipo, v_atual, v_registro, p_dta_andamento
      FROM es_dem_atividade
     WHERE seq_atividade = p_seq_atividade
       AND cod_cliente = p_cod_cliente
       AND cod_rep_externo = p_cod_rep_externo
       FOR UPDATE;

    v_aberto := CASE v_tipo WHEN 'NEGOCIACAO' THEN 'EM_ANDAMENTO' WHEN 'PROPOSTA' THEN 'APRESENTADO' END;
    v_atual := COALESCE(v_atual, v_aberto);

    IF v_aberto IS NULL OR p_anterior IS NULL OR p_andamento IS NULL
       OR p_anterior NOT IN (v_aberto, 'FECHADO', 'PERDIDO')
       OR p_andamento NOT IN (v_aberto, 'FECHADO', 'PERDIDO') THEN
        p_http_status := 422;
    ELSIF v_atual = p_andamento THEN
        p_dta_andamento := COALESCE(p_dta_andamento, v_registro);
        p_http_status := 200;
    ELSIF v_atual <> p_anterior THEN
        p_http_status := 409;
    ELSE
        UPDATE es_dem_atividade
           SET sta_andamento = p_andamento,
               dta_andamento = SYSDATE
         WHERE seq_atividade = p_seq_atividade
           AND cod_cliente = p_cod_cliente
           AND cod_rep_externo = p_cod_rep_externo
        RETURNING dta_andamento INTO p_dta_andamento;
        p_http_status := 200;
    END IF;
EXCEPTION
    WHEN NO_DATA_FOUND THEN
        p_http_status := 404;
END;
/
