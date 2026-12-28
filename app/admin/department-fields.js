"use client";

import { useState } from "react";
import { departments, designations, staffDepartments } from "../operations/employee.mjs";
import s from "./staff.module.css";

export default function DepartmentFields({ person = {}, values, onChange }) {
  const [primary, setPrimary] = useState(person.department || "");
  const [title, setTitle] = useState(person.designation || "");
  const [second, setSecond] = useState(person.additionalDesignation || "");
  const [others, setOthers] = useState(() => staffDepartments(person).slice(1));
  const department = values?.department ?? primary;
  const designation = values?.designation ?? title;
  const additionalDesignation = values?.additionalDesignation ?? second;
  const selected = values?.extraDepartments ?? others;
  const allTitles = [...new Set([...designations, person.designation, person.additionalDesignation].filter(Boolean))];
  const allDepartments = [...new Set([...departments, ...staffDepartments(person)])];
  const set = (delta) => {
    if (onChange) return onChange(delta);
    if ("department" in delta) setPrimary(delta.department);
    if ("designation" in delta) setTitle(delta.designation);
    if ("additionalDesignation" in delta) setSecond(delta.additionalDesignation);
    if ("extraDepartments" in delta) setOthers(delta.extraDepartments);
  };
  return <div className={s.assignments}>
    <label>Employee role<select name="designation" value={designation} required
      onChange={({ target }) => set({ designation: target.value, ...(target.value === additionalDesignation ? { additionalDesignation: "" } : {}) })}>
      <option value="">Select a role</option>{allTitles.map((item) => <option key={item}>{item}</option>)}
    </select></label>
    <label>Second role (optional)<select name="additionalDesignation" value={additionalDesignation}
      onChange={({ target }) => set({ additionalDesignation: target.value })}>
      <option value="">None</option>{allTitles.filter((item) => item !== designation).map((item) => <option key={item}>{item}</option>)}
    </select></label>
    <label>Primary department<select name="department" required value={department}
      onChange={({ target }) => set({ department: target.value, extraDepartments: selected.filter((item) => item !== target.value) })}>
      <option value="">Select a department</option>{allDepartments.map((item) => <option key={item}>{item}</option>)}
    </select></label>
    <fieldset className={s.extra}><legend>Additional departments (optional)</legend>
      {allDepartments.filter((item) => item !== department).map((item) =>
        <label key={item}><input type="checkbox" name="extraDepartments" value={item} checked={selected.includes(item)}
          onChange={({ target }) => set({ extraDepartments: target.checked ? [...selected, item] : selected.filter((entry) => entry !== item) })} />{item}</label>)}
    </fieldset>
  </div>;
}
