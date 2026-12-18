{# 一輪結束後印出結果；有任何模型失敗就不印成功訊息，dbt 本身也會以非 0 結束 #}
{% macro landing_report(results) %}
  {%- if execute -%}
    {%- set failed = results | selectattr('status', 'in', ['error', 'fail', 'skipped']) | list -%}
    {%- if failed | length == 0 -%}
      {{ print('Completed successfully: ' ~ (results | length) ~ ' models written to landing') }}
    {%- else -%}
      {{ print('landing run did not complete: ' ~ (failed | length) ~ ' models failed or skipped') }}
    {%- endif -%}
  {%- endif -%}
{% endmacro %}
