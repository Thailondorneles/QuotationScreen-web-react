MERGE INTO ES_PARS_CONF destino
USING (SELECT 100 AS seq_conf FROM dual) origem
ON (destino.seq_conf = origem.seq_conf)
WHEN NOT MATCHED THEN
    INSERT (seq_conf, des_conf, parametro, txt_observacao)
    VALUES (100, 'PERFIS_ACESSO_CONFIGURACOES', '9000',
            'Perfis com acesso a tela de configuracoes. Informe os codigos separados por virgula.');

COMMIT;
