{#
  送件帳號只有 landing.profile_upsert、landing.event_import 的欄位級 INSERT，
  沒有 CREATE、也沒有底表 SELECT，所以 dbt 內建的 table／view／incremental 都不能用
  （它們要建表或暫存表）。這個 materialization 只做一件事：
  INSERT INTO <目標表> (<columns>) <模型的 SELECT>
  模型用 config(alias='<目標表名>', columns=[...]) 指定目標表與要寫的欄位（只能是契約 §1 列的欄位）。
#}
{% materialization landing_insert, adapter='postgres' %}
  {%- set cols = config.require('columns') -%}

  {{ run_hooks(pre_hooks, inside_transaction=False) }}
  {{ run_hooks(pre_hooks, inside_transaction=True) }}

  {% call statement('main') -%}
    insert into {{ this }} ({{ cols | join(', ') }})
    {{ sql }}
  {%- endcall %}

  {{ run_hooks(post_hooks, inside_transaction=True) }}
  {{ adapter.commit() }}
  {{ run_hooks(post_hooks, inside_transaction=False) }}

  {{ return({'relations': []}) }}
{% endmaterialization %}
