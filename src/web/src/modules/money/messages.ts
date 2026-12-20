const en = {
  // Names of queued changes (the sync sheet behind the offline pill lists them while they wait)
  expenseChange: (amount: string) => `Expense ${amount}`,
  incomeChange: (amount: string) => `Income ${amount}`,
  transferChange: (amount: string) => `Transfer ${amount}`,
  editTransactionChange: (amount: string | undefined) => (amount ? `Edit transaction ${amount}` : 'Edit transaction'),
  deleteTransactionChange: 'Delete transaction',
  newCategoryChange: (name: string) => `New category “${name}”`,
  editCategoryChange: (name: string | undefined) => (name ? `Edit category “${name}”` : 'Edit category'),
  newTagChange: (name: string) => `New tag “${name}”`,
  renameTagChange: (name: string) => `Rename tag to “${name}”`,
};

const az: typeof en = {
  expenseChange: (amount) => `Xərc ${amount}`,
  incomeChange: (amount) => `Gəlir ${amount}`,
  transferChange: (amount) => `Köçürmə ${amount}`,
  editTransactionChange: (amount) => (amount ? `Əməliyyatı redaktə et ${amount}` : 'Əməliyyatı redaktə et'),
  deleteTransactionChange: 'Əməliyyatı sil',
  newCategoryChange: (name) => `Yeni kateqoriya “${name}”`,
  editCategoryChange: (name) => (name ? `Kateqoriyanı redaktə et “${name}”` : 'Kateqoriyanı redaktə et'),
  newTagChange: (name) => `Yeni teq “${name}”`,
  renameTagChange: (name) => `Teqin adını “${name}” et`,
};

export const messages = { en, az };
