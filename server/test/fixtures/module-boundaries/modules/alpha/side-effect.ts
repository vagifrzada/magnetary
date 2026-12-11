// Disallowed: an import that binds nothing still loads another module's internal file.
import '../beta/internal';

export const sideEffect = true;
