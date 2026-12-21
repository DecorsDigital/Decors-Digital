"use client";

import { ArcElement, Chart as ChartJS, Legend, Tooltip } from "chart.js";
import jsPDF from "jspdf";
import { useSession, signOut } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import FinanceWorkspace from "./FinanceWorkspace";
import { CategoryDialog, CategoryManager, ControlIcon, DeleteDialog, TransactionDialog } from "./FinanceControls";
import "./finance.css";

// Register Chart.js components
ChartJS.register(ArcElement, Tooltip, Legend);

export default function FinancialManagementPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const [expenses, setExpenses] = useState([]);
  const [income, setIncome] = useState([]);
  const [filteredExpenses, setFilteredExpenses] = useState([]);
  const [filteredIncome, setFilteredIncome] = useState([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState("");
  const [hasLoadedRecords, setHasLoadedRecords] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const mutationLock = useRef(false);
  const [activeTab, setActiveTab] = useState("overview"); // overview, expenses, income
  const [showExpenseForm, setShowExpenseForm] = useState(false);
  const [showIncomeForm, setShowIncomeForm] = useState(false);
  const [editingExpense, setEditingExpense] = useState(null);
  const [editingIncome, setEditingIncome] = useState(null);
  const [expenseFormData, setExpenseFormData] = useState({
    date: new Date().toISOString().split("T")[0],
    category: "",
    subcategory: "",
    company: "",
    description: "",
    amount: "",
    isPaid: true,
  });
  const [incomeFormData, setIncomeFormData] = useState({
    date: new Date().toISOString().split("T")[0],
    category: "",
    subcategory: "",
    company: "",
    description: "",
    amount: "",
    isPaid: true,
  });
  const [error, setError] = useState("");
  const [toast, setToast] = useState({
    show: false,
    message: "",
    type: "success",
  });
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteItem, setDeleteItem] = useState({ type: "", id: "" });

  // Category management states
  const [categories, setCategories] = useState([]);
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [showCategoryListModal, setShowCategoryListModal] = useState(false);
  const [editingCategory, setEditingCategory] = useState(null);
  const [categoryFormData, setCategoryFormData] = useState({
    type: "expense",
    name: "",
    subcategories: [],
  });
  const [newSubcategory, setNewSubcategory] = useState("");
  const [categoryOrigin, setCategoryOrigin] = useState("list");

  // Toast notification helper
  const showToast = (message, type = "success") => {
    setToast({ show: true, message, type });
    setTimeout(
      () => setToast({ show: false, message: "", type: "success" }),
      3000
    );
  };

  // Confirmation dialog helper
  const showDeleteConfirmation = (type, id) => {
    setDeleteItem({ type, id });
    setShowDeleteConfirm(true);
  };

  const handleConfirmDelete = async () => {
    if (mutationLock.current) return;
    mutationLock.current = true;
    setSubmitting(true);
    try {
      if (deleteItem.type === "expense") {
        await handleDeleteExpense(deleteItem.id);
      } else if (deleteItem.type === "income") {
        await handleDeleteIncome(deleteItem.id);
      } else if (deleteItem.type === "category") {
        await handleDeleteCategory(deleteItem.id);
      }
      setShowDeleteConfirm(false);
      setDeleteItem({ type: "", id: "" });
    } catch (error) {
      console.error("Error in handleConfirmDelete:", error);
    } finally {
      mutationLock.current = false;
      setSubmitting(false);
    }
  };

  // Filter and search states
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedMonth, setSelectedMonth] = useState("");
  const [selectedYear, setSelectedYear] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [selectedSubcategory, setSelectedSubcategory] = useState("");
  const [sortBy, setSortBy] = useState("date");
  const [sortOrder, setSortOrder] = useState("desc");


  // Clear all filters function
  const clearAllFilters = () => {
    setSearchTerm("");
    setSelectedMonth("");
    setSelectedYear("");
    setSelectedCategory("");
    setSelectedSubcategory("");
    setSortBy("date");
    setSortOrder("desc");
  };

  // Get categories by type
  const getCategoriesByType = (type) => {
    return categories.filter((cat) => cat.type === type);
  };

  const expenseCategories = getCategoriesByType("expense");
  const incomeCategories = getCategoriesByType("income");

  // Get subcategories for a specific category
  const getSubcategoriesForCategory = (categoryName, type) => {
    const category = categories.find(
      (cat) => cat.type === type && cat.name === categoryName
    );
    return category ? category.subcategories || [] : [];
  };

  // Generate month and year options
  const months = [
    { value: "", label: "All Months" },
    { value: "0", label: "January" },
    { value: "1", label: "February" },
    { value: "2", label: "March" },
    { value: "3", label: "April" },
    { value: "4", label: "May" },
    { value: "5", label: "June" },
    { value: "6", label: "July" },
    { value: "7", label: "August" },
    { value: "8", label: "September" },
    { value: "9", label: "October" },
    { value: "10", label: "November" },
    { value: "11", label: "December" },
  ];

  const currentYear = new Date().getFullYear();
  const yearValues = new Set(Array.from({length: 5}, (_, i) => currentYear - i));
  [...expenses, ...income].forEach(record => {
    const year = new Date(record.date).getFullYear();
    if (Number.isFinite(year)) yearValues.add(year);
  });
  const years = [{value: "", label: "All Years"}, ...[...yearValues].sort((a,b)=>b-a).map(year=>({value: String(year), label: String(year)}))];

  useEffect(() => {
    // Redirect to signin if not authenticated
    if (status === "loading") return; // Still loading
    if (status === "unauthenticated") {
      router.push("/admin/auth/signin");
      return;
    }
    if (session) {
      fetchData();
    }
  }, [session, status, router]);

  useEffect(() => {
    applyFilters();
  }, [
    expenses,
    income,
    searchTerm,
    selectedMonth,
    selectedYear,
    selectedCategory,
    selectedSubcategory,
    sortBy,
    sortOrder,
  ]);

  const fetchData = async () => {
    setFetchError("");
    try {
      const responses = await Promise.all([
        fetch("/api/admin/expenses", {cache: "no-store"}),
        fetch("/api/admin/income", {cache: "no-store"}),
        fetch("/api/admin/categories", {cache: "no-store"}),
      ]);
      if (responses.some(response => response.status === 401)) {
        router.push("/admin/auth/signin");
        return;
      }
      if (responses.some(response => !response.ok)) throw new Error("Could not load all finance records.");
      const [expensesData, incomeData, categoriesData] = await Promise.all(responses.map(response => response.json()));
      if (!Array.isArray(expensesData.expenses) || !Array.isArray(incomeData.income) || !Array.isArray(categoriesData.categories)) throw new Error("Unexpected data format.");
      setExpenses(expensesData.expenses);
      setIncome(incomeData.income);
      setCategories(categoriesData.categories);
      setHasLoadedRecords(true);
    } catch (error) {
      setFetchError("Could not refresh the finance records. Please retry; existing records have not been changed.");
    } finally {
      setLoading(false);
    }
  };

  const applyFilters = () => {
    let filteredExp = [...expenses];
    let filteredInc = [...income];

    // Search across descriptions, companies and category names.
    const query = searchTerm.trim().toLowerCase();
    if (query) {
      const matches = record => [record.description, record.company, record.category, record.subcategory].some(value => String(value ?? "").toLowerCase().includes(query));
      filteredExp = filteredExp.filter(matches);
      filteredInc = filteredInc.filter(matches);
    }

    // Month filter
    if (selectedMonth !== "") {
      filteredExp = filteredExp.filter((expense) => {
        const expenseDate = new Date(expense.date);
        return expenseDate.getMonth() === parseInt(selectedMonth);
      });
      filteredInc = filteredInc.filter((income) => {
        const incomeDate = new Date(income.date);
        return incomeDate.getMonth() === parseInt(selectedMonth);
      });
    }

    // Year filter
    if (selectedYear !== "") {
      filteredExp = filteredExp.filter((expense) => {
        const expenseDate = new Date(expense.date);
        return expenseDate.getFullYear() === parseInt(selectedYear);
      });
      filteredInc = filteredInc.filter((income) => {
        const incomeDate = new Date(income.date);
        return incomeDate.getFullYear() === parseInt(selectedYear);
      });
    }

    // Category filter
    if (selectedCategory !== "") {
      filteredExp = filteredExp.filter(
        (expense) => expense.category === selectedCategory
      );
      filteredInc = filteredInc.filter(
        (income) => income.category === selectedCategory
      );
    }

    // Subcategory filter
    if (selectedSubcategory !== "") {
      filteredExp = filteredExp.filter(
        (expense) => (expense.subcategory || "") === selectedSubcategory
      );
      filteredInc = filteredInc.filter(
        (income) => (income.subcategory || "") === selectedSubcategory
      );
    }

    // Sort
    const sortFunction = (a, b) => {
      let aValue, bValue;
      switch (sortBy) {
        case "date":
          aValue = new Date(a.date).getTime() || 0;
          bValue = new Date(b.date).getTime() || 0;
          break;
        case "amount":
          aValue = Number(a.amount || 0);
          bValue = Number(b.amount || 0);
          break;
        case "category":
          aValue = String(a.category || "").toLowerCase();
          bValue = String(b.category || "").toLowerCase();
          break;
        default:
          aValue = new Date(a.date).getTime() || 0;
          bValue = new Date(b.date).getTime() || 0;
      }

      if (aValue === bValue) return 0;
      if (sortOrder === "asc") {
        return aValue > bValue ? 1 : -1;
      } else {
        return aValue < bValue ? 1 : -1;
      }
    };

    filteredExp.sort(sortFunction);
    filteredInc.sort(sortFunction);

    setFilteredExpenses(filteredExp);
    setFilteredIncome(filteredInc);
  };

  const handleExpenseSubmit = async (e) => {
    e.preventDefault();
    if (mutationLock.current) return;
    mutationLock.current = true;
    setSubmitting(true);
    setError("");

    try {
      const url = editingExpense
        ? `/api/admin/expenses/${editingExpense._id}`
        : "/api/admin/expenses";
      const method = editingExpense ? "PUT" : "POST";

      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(expenseFormData),
      });

      if (response.ok) {
        setShowExpenseForm(false);
        setEditingExpense(null);
        setExpenseFormData({
          date: new Date().toISOString().split("T")[0],
          category: "",
          subcategory: "",
          company: "",
          description: "",
          amount: "",
          isPaid: false,
        });
        fetchData();
        showToast(
          editingExpense
            ? "Expense updated successfully!"
            : "Expense added successfully!"
        );
      } else {
        const data = await response.json();
        setError(data.message || "Failed to save expense");
        showToast(data.message || "Failed to save expense", "error");
      }
    } catch (error) {
      setError("Failed to save expense");
      showToast("Failed to save expense", "error");
    } finally {
      mutationLock.current = false;
      setSubmitting(false);
    }
  };

  const handleIncomeSubmit = async (e) => {
    e.preventDefault();
    if (mutationLock.current) return;
    mutationLock.current = true;
    setSubmitting(true);
    setError("");

    try {
      const url = editingIncome
        ? `/api/admin/income/${editingIncome._id}`
        : "/api/admin/income";
      const method = editingIncome ? "PUT" : "POST";

      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(incomeFormData),
      });

      if (response.ok) {
        setShowIncomeForm(false);
        setEditingIncome(null);
        setIncomeFormData({
          date: new Date().toISOString().split("T")[0],
          category: "",
          subcategory: "",
          company: "",
          description: "",
          amount: "",
          isPaid: false,
        });
        fetchData();
        showToast(
          editingIncome
            ? "Income updated successfully!"
            : "Income added successfully!"
        );
      } else {
        const data = await response.json();
        setError(data.message || "Failed to save income");
        showToast(data.message || "Failed to save income", "error");
      }
    } catch (error) {
      setError("Failed to save income");
      showToast("Failed to save income", "error");
    } finally {
      mutationLock.current = false;
      setSubmitting(false);
    }
  };

  const handleEditExpense = (expense) => {
    setError("");
    setEditingExpense(expense);
    setExpenseFormData({
      date: new Date(expense.date).toISOString().split("T")[0],
      category: expense.category,
      subcategory: expense.subcategory || "",
      company: expense.company || "",
      description: expense.description,
      amount: expense.amount.toString(),
      isPaid: expense.isPaid !== undefined ? expense.isPaid : true,
    });
    setShowExpenseForm(true);
  };

  const handleEditIncome = (income) => {
    setError("");
    setEditingIncome(income);
    setIncomeFormData({
      date: new Date(income.date).toISOString().split("T")[0],
      category: income.category,
      subcategory: income.subcategory || "",
      company: income.company || "",
      description: income.description,
      amount: income.amount.toString(),
      isPaid: income.isPaid !== undefined ? income.isPaid : true,
    });
    setShowIncomeForm(true);
  };

  const handleDeleteExpense = async (id) => {
    try {
      const response = await fetch(`/api/admin/expenses/${id}`, {
        method: "DELETE",
      });

      if (response.ok) {
        fetchData();
        showToast("Expense deleted successfully!");
      } else {
        const data = await response.json();
        setError(data.message || "Failed to delete expense");
        showToast(data.message || "Failed to delete expense", "error");
      }
    } catch (error) {
      setError("Failed to delete expense");
      showToast("Failed to delete expense", "error");
    }
  };

  const handleDeleteIncome = async (id) => {
    try {
      const response = await fetch(`/api/admin/income/${id}`, {
        method: "DELETE",
      });

      if (response.ok) {
        fetchData();
        showToast("Income deleted successfully!");
      } else {
        const data = await response.json();
        setError(data.message || "Failed to delete income");
        showToast(data.message || "Failed to delete income", "error");
      }
    } catch (error) {
      setError("Failed to delete income");
      showToast("Failed to delete income", "error");
    }
  };

  const handleLogout = async () => {
    try {
      showToast("Logging out...");
      // Use NextAuth signOut
      await signOut({
        callbackUrl: "/admin/auth/signin",
        redirect: true,
      });
    } catch (error) {
      showToast("Failed to logout", "error");
    }
  };

  // Category management functions
  const handleCategorySubmit = async (e) => {
    e.preventDefault();
    if (mutationLock.current) return;
    mutationLock.current = true;
    setSubmitting(true);
    setError("");

    try {
      const url = editingCategory
        ? `/api/admin/categories/${editingCategory._id}`
        : "/api/admin/categories";
      const method = editingCategory ? "PUT" : "POST";

      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(categoryFormData),
      });

      if (response.ok) {
        const data = await response.json();
        setShowCategoryModal(false);

        // If we're editing, go back to category list
        if (editingCategory || categoryOrigin === "list") {
          setShowCategoryListModal(true);
        } else {
          // If we're creating a new category, check if we should return to a form
          if (categoryOrigin === "expense" && categoryFormData.type === "expense") {
            setShowExpenseForm(true);
            setExpenseFormData({
              ...expenseFormData,
              category: categoryFormData.name,
              subcategory: "",
            });
          } else if (categoryOrigin === "income" && categoryFormData.type === "income") {
            setShowIncomeForm(true);
            setIncomeFormData({
              ...incomeFormData,
              category: categoryFormData.name,
              subcategory: "",
            });
          } else {
            setShowCategoryListModal(true);
          }
        }

        setEditingCategory(null);
        setCategoryFormData({
          type: "expense",
          name: "",
          subcategories: [],
        });
        fetchData();
        showToast(
          editingCategory
            ? "Category updated successfully!"
            : "Category added successfully!"
        );
      } else {
        const data = await response.json();
        setError(data.message || "Failed to save category");
        showToast(data.message || "Failed to save category", "error");
      }
    } catch (error) {
      setError("Failed to save category");
      showToast("Failed to save category", "error");
    } finally {
      mutationLock.current = false;
      setSubmitting(false);
    }
  };

  const handleEditCategory = (category) => {
    setError("");
    setCategoryOrigin("list");
    setEditingCategory(category);
    setCategoryFormData({
      type: category.type,
      name: category.name,
      subcategories: category.subcategories || [],
    });
    setShowCategoryListModal(false);
    setShowCategoryModal(true);
  };

  const handleDeleteCategory = async (id) => {
    try {
      const response = await fetch(`/api/admin/categories/${id}`, {
        method: "DELETE",
      });

      if (response.ok) {
        fetchData();
        showToast("Category deleted successfully!");
      } else {
        const data = await response.json();
        setError(data.message || "Failed to delete category");
        showToast(data.message || "Failed to delete category", "error");
      }
    } catch (error) {
      setError("Failed to delete category");
      showToast("Failed to delete category", "error");
    }
  };

  const addSubcategory = () => {
    if (
      newSubcategory.trim() &&
      !categoryFormData.subcategories.includes(newSubcategory.trim())
    ) {
      setCategoryFormData({
        ...categoryFormData,
        subcategories: [
          ...categoryFormData.subcategories,
          newSubcategory.trim(),
        ],
      });
      setNewSubcategory("");
    }
  };

  const removeSubcategory = (index) => {
    setCategoryFormData({
      ...categoryFormData,
      subcategories: categoryFormData.subcategories.filter(
        (_, i) => i !== index
      ),
    });
  };

  // PDF Export functions
  const exportToPDF = async (type) => {
    try {
      // Dynamically import jspdf-autotable
      const autoTable = (await import("jspdf-autotable")).default;

      const doc = new jsPDF();
      const pageWidth = doc.internal.pageSize.width;

      // Add title
      doc.setFontSize(18);
      doc.setFont("helvetica", "bold");
      doc.text("Financial Management Report", pageWidth / 2, 20, {
        align: "center",
      });

      // Add subtitle with type and date
      doc.setFontSize(12);
      doc.setFont("helvetica", "normal");
      const currentDate = new Date().toLocaleDateString();
      doc.text(
        `${
          type.charAt(0).toUpperCase() + type.slice(1)
        } Report - ${currentDate}`,
        pageWidth / 2,
        30,
        { align: "center" }
      );

      // Add filter information if any filters are applied
      let filterInfo = [];
      if (searchTerm) filterInfo.push(`Search: "${searchTerm}"`);
      if (selectedMonth !== "") {
        const monthName =
          months.find((m) => m.value === selectedMonth)?.label || selectedMonth;
        filterInfo.push(`Month: ${monthName}`);
      }
      if (selectedYear !== "") filterInfo.push(`Year: ${selectedYear}`);
      if (selectedCategory !== "")
        filterInfo.push(`Category: ${selectedCategory}`);
      if (selectedSubcategory !== "")
        filterInfo.push(`Subcategory: ${selectedSubcategory}`);

      if (filterInfo.length > 0) {
        doc.setFontSize(10);
        doc.text(`Filters Applied: ${filterInfo.join(", ")}`, 14, 40);
      }

      if (type === "expenses") {
        await exportExpensesToPDF(doc, autoTable);
      } else if (type === "income") {
        await exportIncomeToPDF(doc, autoTable);
      } else if (type === "overview") {
        await exportOverviewToPDF(doc, autoTable);
      }
    } catch (error) {
      console.error("Error exporting PDF:", error);
      showToast("Failed to export PDF", "error");
    }
  };

  const exportExpensesToPDF = (doc, autoTable) => {
    const tableData = filteredExpenses.map((expense) => [
      new Date(expense.date).toLocaleDateString(),
      expense.category,
      expense.subcategory || "",
      expense.description,
      `Tk ${expense.amount.toLocaleString()}`,
    ]);

    autoTable(doc, {
      startY: 50,
      head: [["Date", "Category", "Subcategory", "Description", "Amount"]],
      body: tableData,
      theme: "grid",
      headStyles: {
        fillColor: [88, 70, 198],
        textColor: [255, 255, 255],
        fontStyle: "bold",
      },
      styles: {
        fontSize: 10,
        cellPadding: 5,
      },
      columnStyles: {
        0: { cellWidth: 25 },
        1: { cellWidth: 30 },
        2: { cellWidth: 30 },
        3: { cellWidth: 60 },
        4: { cellWidth: 30, halign: "right" },
      },
    });

    // Add summary
    const finalY = doc.lastAutoTable.finalY + 10;
    doc.setFontSize(12);
    doc.setFont("helvetica", "bold");
    doc.text(
      `Total Expenses: Tk ${filteredExpenses
        .reduce((sum, expense) => sum + Number(expense.amount || 0), 0)
        .toLocaleString()}`,
      14,
      finalY
    );

    doc.save(`expenses-report-${new Date().toISOString().split("T")[0]}.pdf`);
  };

  const exportIncomeToPDF = (doc, autoTable) => {
    const tableData = filteredIncome.map((income) => [
      new Date(income.date).toLocaleDateString(),
      income.category,
      income.subcategory || "",
      income.description,
      `Tk ${income.amount.toLocaleString()}`,
    ]);

    autoTable(doc, {
      startY: 50,
      head: [["Date", "Category", "Subcategory", "Description", "Amount"]],
      body: tableData,
      theme: "grid",
      headStyles: {
        fillColor: [88, 70, 198],
        textColor: [255, 255, 255],
        fontStyle: "bold",
      },
      styles: {
        fontSize: 10,
        cellPadding: 5,
      },
      columnStyles: {
        0: { cellWidth: 25 },
        1: { cellWidth: 30 },
        2: { cellWidth: 30 },
        3: { cellWidth: 60 },
        4: { cellWidth: 30, halign: "right" },
      },
    });

    // Add summary
    const finalY = doc.lastAutoTable.finalY + 10;
    doc.setFontSize(12);
    doc.setFont("helvetica", "bold");
    doc.text(
      `Total Income: Tk ${filteredIncome
        .reduce((sum, income) => sum + Number(income.amount || 0), 0)
        .toLocaleString()}`,
      14,
      finalY
    );

    doc.save(`income-report-${new Date().toISOString().split("T")[0]}.pdf`);
  };

  const exportOverviewToPDF = (doc, autoTable) => {
    // Summary section
    doc.setFontSize(14);
    doc.setFont("helvetica", "bold");
    doc.text("Financial Summary", 14, 50);

    doc.setFontSize(12);
    doc.setFont("helvetica", "normal");
    doc.text(`Total Income: Tk ${totalIncome.toLocaleString()}`, 14, 65);
    doc.text(`Total Expenses: Tk ${totalExpenses.toLocaleString()}`, 14, 75);
    doc.text(`Net Amount: Tk ${netAmount.toLocaleString()}`, 14, 85);

    // Top expenses by category
    const expenseByCategory = Object.create(null);
    filteredExpenses.forEach((expense) => {
      expenseByCategory[expense.category] =
        (expenseByCategory[expense.category] || 0) + Number(expense.amount || 0);
    });

    const topExpenses = Object.entries(expenseByCategory)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 5);

    if (topExpenses.length > 0) {
      doc.setFontSize(14);
      doc.setFont("helvetica", "bold");
      doc.text("Top Expense Categories", 14, 110);

      const expenseData = topExpenses.map(([category, amount]) => [
        category,
        `Tk ${amount.toLocaleString()}`,
      ]);

      autoTable(doc, {
        startY: 120,
        head: [["Category", "Amount"]],
        body: expenseData,
        theme: "grid",
        headStyles: {
          fillColor: [88, 70, 198],
          textColor: [255, 255, 255],
          fontStyle: "bold",
        },
        styles: {
          fontSize: 10,
          cellPadding: 5,
        },
        columnStyles: {
          0: { cellWidth: 100 },
          1: { cellWidth: 50, halign: "right" },
        },
      });
    }

    // Top income by category
    const incomeByCategory = Object.create(null);
    filteredIncome.forEach((income) => {
      incomeByCategory[income.category] =
        (incomeByCategory[income.category] || 0) + Number(income.amount || 0);
    });

    const topIncome = Object.entries(incomeByCategory)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 5);

    if (topIncome.length > 0) {
      const finalY = doc.lastAutoTable ? doc.lastAutoTable.finalY + 20 : 180;

      doc.setFontSize(14);
      doc.setFont("helvetica", "bold");
      doc.text("Top Income Categories", 14, finalY);

      const incomeData = topIncome.map(([category, amount]) => [
        category,
        `Tk ${amount.toLocaleString()}`,
      ]);

      autoTable(doc, {
        startY: finalY + 10,
        head: [["Category", "Amount"]],
        body: incomeData,
        theme: "grid",
        headStyles: {
          fillColor: [88, 70, 198],
          textColor: [255, 255, 255],
          fontStyle: "bold",
        },
        styles: {
          fontSize: 10,
          cellPadding: 5,
        },
        columnStyles: {
          0: { cellWidth: 100 },
          1: { cellWidth: 50, halign: "right" },
        },
      });
    }

    doc.save(
      `financial-overview-${new Date().toISOString().split("T")[0]}.pdf`
    );
  };

  // Calculate totals
  const totalExpenses = filteredExpenses.reduce(
    (sum, expense) => sum + Number(expense.amount || 0),
    0
  );
  const totalIncome = filteredIncome.reduce(
    (sum, income) => sum + Number(income.amount || 0),
    0
  );
  const netAmount = totalIncome - totalExpenses;

  const closeCategoryForm = () => {
    setShowCategoryModal(false);
    setEditingCategory(null);
    setNewSubcategory("");
    if (categoryOrigin === "expense") setShowExpenseForm(true);
    else if (categoryOrigin === "income") setShowIncomeForm(true);
    else setShowCategoryListModal(true);
  };
  const modalOpen = showExpenseForm || showIncomeForm || showCategoryModal || showCategoryListModal || showDeleteConfirm;
  useEffect(() => {
    if (!modalOpen) return;
    const previous = document.activeElement;
    const priorOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusTimer = setTimeout(() => {
      const dialogs = document.querySelectorAll(".finance-root [role='dialog']");
      const dialog = document.querySelector("[data-fin-confirm]") || dialogs[dialogs.length - 1];
      if (dialog) (dialog.querySelector("input:not([type='hidden']):not([type='radio'])") || dialog.querySelector(".fin-dialog-footer button") || dialog.querySelector(".fin-dialog-close"))?.focus();
    }, 0);
    const onKey = (event) => {
      const dialogs = document.querySelectorAll(".finance-root [role='dialog']");
      const dialog = document.querySelector("[data-fin-confirm]") || dialogs[dialogs.length - 1];
      if (!dialog) return;
      if (event.key === "Escape" && !mutationLock.current) {
        if (showDeleteConfirm) setShowDeleteConfirm(false);
        else if (showExpenseForm) setShowExpenseForm(false);
        else if (showIncomeForm) setShowIncomeForm(false);
        else if (showCategoryModal) closeCategoryForm();
        else if (showCategoryListModal) setShowCategoryListModal(false);
      }
      if (event.key === "Tab") {
        const focusable = [...dialog.querySelectorAll("button:not([disabled]), input:not([disabled]), select:not([disabled]):not([aria-hidden='true']), textarea:not([disabled]), [tabindex='0']")].filter(el=>el.getClientRects().length>0 && el.tabIndex!==-1);
        const first = focusable[0], last = focusable[focusable.length-1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => { clearTimeout(focusTimer); document.removeEventListener("keydown", onKey); document.body.style.overflow = priorOverflow; if (previous instanceof HTMLElement && document.contains(previous)) previous.focus(); };
  }, [modalOpen, showExpenseForm, showIncomeForm, showCategoryModal, showCategoryListModal, showDeleteConfirm, categoryOrigin]);

  const addTransaction = (type) => {
    setError("");
    const form = { date: new Date().toISOString().split("T")[0], category: "", subcategory: "", company: "", description: "", amount: "", isPaid: false };
    if (type === "income") {
      setEditingIncome(null); setIncomeFormData(form); setShowIncomeForm(true);
    } else {
      setEditingExpense(null); setExpenseFormData(form); setShowExpenseForm(true);
    }
  };
  const changeTab = (tab) => {
    setActiveTab(tab);
    if (selectedCategory && tab !== "overview" && !categories.some(c => c.name === selectedCategory && c.type === (tab === "income" ? "income" : "expense"))) {
      setSelectedCategory(""); setSelectedSubcategory("");
    }
  };
  const filterSetters = { search: setSearchTerm, month: setSelectedMonth, year: setSelectedYear, category: setSelectedCategory, subcategory: setSelectedSubcategory, sortBy: setSortBy, sortOrder: setSortOrder };
  if (loading || status !== "authenticated") {
    return <div className="finance-root fin-loading" role="status"><div className="spinner-border" aria-hidden="true"/><h2>Loading finance workspace</h2><p>Preparing your secure session…</p></div>;
  }
  if (fetchError && !hasLoadedRecords) {
    return <div className="finance-root fin-loading" role="alert"><h2>Finance records unavailable</h2><p>{fetchError}</p><button type="button" className="fin-button fin-button-primary" onClick={() => {setLoading(true); fetchData();}}>Retry connection</button><button type="button" className="fin-button fin-button-outline" onClick={handleLogout}>Sign out</button></div>;
  }

  return (
    <div className="finance-root">
      <FinanceWorkspace
        showAdminBack={session?.user?.role === "admin"}
        activeTab={activeTab}
        onTab={changeTab}
        onAddIncome={() => addTransaction("income")}
        onAddExpense={() => addTransaction("expense")}
        onCategories={() => { setError(""); setShowCategoryListModal(true); }}
        onExport={() => exportToPDF(activeTab)}
        onLogout={handleLogout}
        expenses={filteredExpenses} income={filteredIncome}
        categories={categories} months={months} years={years}
        filters={{search:searchTerm,month:selectedMonth,year:selectedYear,category:selectedCategory,subcategory:selectedSubcategory,sortBy,sortOrder}}
        onFilter={(name,value) => filterSetters[name]?.(value)}
        resetFilters={clearAllFilters}
        onEditExpense={handleEditExpense} onEditIncome={handleEditIncome}
        onDeleteExpense={id=>showDeleteConfirmation("expense",id)}
        onDeleteIncome={id=>showDeleteConfirmation("income",id)}
        error={fetchError} onRetry={fetchData}
      />
      {showExpenseForm && (
        <TransactionDialog type="expense" editing={editingExpense} data={expenseFormData} onChange={setExpenseFormData}
          categories={expenseCategories} subcategories={getSubcategoriesForCategory(expenseFormData.category,"expense")}
          error={error} busy={submitting} onSubmit={handleExpenseSubmit}
          onClose={()=>{setShowExpenseForm(false);setEditingExpense(null);setError("");}}
          onCreateCategory={()=>{setCategoryOrigin("expense");setNewSubcategory("");setEditingCategory(null);setCategoryFormData({type:"expense",name:"",subcategories:[]});setShowExpenseForm(false);setShowCategoryModal(true);setError("");}}
        />
      )}
      {showIncomeForm && (
        <TransactionDialog type="income" editing={editingIncome} data={incomeFormData} onChange={setIncomeFormData}
          categories={incomeCategories} subcategories={getSubcategoriesForCategory(incomeFormData.category,"income")}
          error={error} busy={submitting} onSubmit={handleIncomeSubmit}
          onClose={()=>{setShowIncomeForm(false);setEditingIncome(null);setError("");}}
          onCreateCategory={()=>{setCategoryOrigin("income");setNewSubcategory("");setEditingCategory(null);setCategoryFormData({type:"income",name:"",subcategories:[]});setShowIncomeForm(false);setShowCategoryModal(true);setError("");}}
        />
      )}
      {showCategoryModal && (
        <CategoryDialog editing={editingCategory} data={categoryFormData} onChange={setCategoryFormData} origin={categoryOrigin}
          newSubcategory={newSubcategory} setNewSubcategory={setNewSubcategory} onAddSubcategory={addSubcategory}
          onRemoveSubcategory={removeSubcategory} onSubmit={handleCategorySubmit} onClose={closeCategoryForm} error={error} busy={submitting}
        />
      )}
      {showCategoryListModal && (
        <CategoryManager categories={categories} onClose={()=>setShowCategoryListModal(false)}
          onEdit={handleEditCategory} onDelete={id=>showDeleteConfirmation("category",id)}
          onAdd={type=>{setShowCategoryListModal(false);setShowCategoryModal(true);setCategoryOrigin("list");setNewSubcategory("");setEditingCategory(null);setCategoryFormData({type,name:"",subcategories:[]});setError("");}}
        />
      )}
      {showDeleteConfirm && (
        <DeleteDialog type={deleteItem.type} busy={submitting} onClose={()=>setShowDeleteConfirm(false)} onConfirm={handleConfirmDelete}/>
      )}
      {toast.show && (
        <div className="fin-toast" role={toast.type==="error"?"alert":"status"}>
          <ControlIcon name={toast.type==="error"?"alert":"check"} size={20}/>
          <span>{toast.message}</span><button type="button" aria-label="Dismiss notification" onClick={()=>setToast({show:false,message:"",type:"success"})}><ControlIcon name="close" size={17}/></button>
        </div>
      )}
    </div>
  );
}

