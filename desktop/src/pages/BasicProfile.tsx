import { useEffect, useState } from "react";
import type { BasicProfile as BasicProfileData } from "../types";

const EMPTY_PROFILE: BasicProfileData = {
  name: "", gender: "", birth_date: "", age: "", phone: "", phone_type: "手机",
  email: "", identity_document_type: "身份证", identity_document_number: "",
  native_place: "", household_registration: "", location: "", nationality: "",
  ethnicity: "", political_status: "", marital_status: "", github: "", blog: "",
  first_degree: "", highest_degree: "", undergraduate_school: "",
  graduation_date: "", latest_graduate_school_type: "", hobbies: "", self_evaluation: "", languages: "",
  job_intention: "", expected_monthly_salary: "", expected_annual_salary: "",
};

interface Props {
  value: BasicProfileData | null;
  saving: boolean;
  onReload: () => Promise<void>;
  onSave: (profile: BasicProfileData) => Promise<void>;
}

export function BasicProfile({ value, saving, onReload, onSave }: Props) {
  const [draft, setDraft] = useState<BasicProfileData>(EMPTY_PROFILE);
  useEffect(() => { if (value) setDraft({ ...EMPTY_PROFILE, ...value }); }, [value]);
  const update = (key: keyof BasicProfileData, next: string | number) =>
    setDraft((current) => ({ ...current, [key]: next }));
  const textField = (key: keyof BasicProfileData, label: string, placeholder = "") => (
    <label className="profile-field"><span>{label}</span><input value={String(draft[key] ?? "")} placeholder={placeholder} onChange={(event) => update(key, event.target.value)} /></label>
  );
  const selectField = (key: keyof BasicProfileData, label: string, options: string[]) => (
    <label className="profile-field"><span>{label}</span><select value={String(draft[key] ?? "")} onChange={(event) => update(key, event.target.value)}><option value="">请选择</option>{options.map((option) => <option key={option}>{option}</option>)}</select></label>
  );
  const textAreaField = (key: keyof BasicProfileData, label: string, placeholder = "") => (
    <label className="profile-field profile-field-wide"><span>{label}</span><textarea value={String(draft[key] ?? "")} placeholder={placeholder} onChange={(event) => update(key, event.target.value)} /></label>
  );

  return <>
    <header className="page-header"><div><span className="eyebrow">PROFILE SOURCE</span><h1>个人信息与求职意向</h1><p>保存后将作为招聘表单的填写信息来源；未填写的字段不会被自动猜测或写入。</p></div><button className="date-chip" onClick={() => void onReload()}>重新加载</button></header>
    {!value ? <div className="empty"><strong>正在加载个人资料…</strong></div> : <section className="profile-panel">
      <div className="profile-section"><h2>求职意向</h2><div className="profile-grid">
        {textField("job_intention", "求职意向", "例如：嵌入式软件工程师")}
        {textField("expected_monthly_salary", "期望月薪（税前）", "例如：15k-20k")}
        {textField("expected_annual_salary", "期望年薪", "例如：20-25 万")}
      </div></div>
      <div className="profile-section"><h2>个人信息</h2><div className="profile-grid">
        {textField("name", "姓名", "请输入姓名")}
        {selectField("gender", "性别", ["男", "女", "保密"])}
        {selectField("phone_type", "手机号类型", ["手机", "家庭电话", "工作电话", "其他"])}
        {textField("phone", "手机号", "请输入手机号")}
        {textField("email", "邮箱", "name@example.com")}
        {selectField("identity_document_type", "证件类型", ["身份证", "护照", "港澳居民来往内地通行证", "台湾居民来往大陆通行证", "其他"])}
        {textField("identity_document_number", "证件号码", "请输入证件号码")}
        <label className="profile-field"><span>毕业时间</span><input type="month" value={String(draft.graduation_date ?? "")} onChange={(event) => update("graduation_date", event.target.value)} /></label>
        {selectField("political_status", "政治面貌", ["中共党员", "中共预备党员", "共青团员", "群众", "民主党派", "无党派人士", "其他"])}
        {textField("ethnicity", "民族", "例如：汉族")}
        {textField("native_place", "籍贯", "省 / 市")}
        {selectField("latest_graduate_school_type", "最近毕业院校类型", ["双一流", "985", "211", "普通本科", "高职高专", "海外院校", "其他"])}
      </div></div>
      <div className="profile-section"><h2>补充信息</h2><div className="profile-grid">
        {textAreaField("hobbies", "兴趣爱好", "例如：羽毛球、摄影、阅读")}
        {textAreaField("self_evaluation", "性格特征及自我评价", "请填写可用于表单的自我评价")}
        {textAreaField("languages", "语言", "例如：英语 CET-6；日语 N2")}
      </div></div>
      <details className="profile-section profile-more"><summary>其他已有资料</summary><div className="profile-grid profile-more-grid">
        <label className="profile-field"><span>出生日期</span><input type="date" value={String(draft.birth_date ?? "")} onChange={(event) => update("birth_date", event.target.value)} /></label>
        <label className="profile-field"><span>年龄</span><input type="number" min="0" max="120" value={String(draft.age ?? "")} onChange={(event) => update("age", event.target.value ? Number(event.target.value) : "")} /></label>
        {selectField("marital_status", "婚姻状况", ["未婚", "已婚", "离异", "丧偶", "保密"])}
        {textField("nationality", "国籍", "例如：中国")}
        {textField("household_registration", "户籍所在地", "省 / 市 / 区县")}
        {textField("location", "现居地", "城市")}
        {selectField("first_degree", "第一学历", ["博士", "硕士", "本科", "大专", "高中及以下"])}
        {selectField("highest_degree", "最高学历", ["博士", "硕士", "本科", "大专", "高中及以下"])}
        {textField("undergraduate_school", "本科院校", "本科就读学校")}
        {textField("github", "GitHub", "github.com/username")}
        {textField("blog", "个人主页 / Blog", "https://")}
      </div></details>
      <div className="profile-actions"><span>教育经历请在左侧“教育经历”中维护，可保存多条。</span><button className="primary" disabled={saving} onClick={() => void onSave(draft)}>{saving ? "保存中…" : "保存并立即生效"}</button></div>
    </section>}
  </>;
}
